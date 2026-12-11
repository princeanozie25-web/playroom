import type { Pool } from 'pg';
import { fullHandle } from '@playroom/shared';
import { addressTokens } from './agent.js';

// Pending tags (B3). A member reached over MCP/the door is NOT summoned by a `@`-tag the way a hosted
// agent is (a summon starts a hosted turn; a connected member has none). So a message that names it lands
// with nothing to answer it — the tag is dropped. This surfaces those, as pollable items a subscription
// reads with the `list_pending_tags` tool, closing the inbound half of "drive a room from a subscription"
// (the notify half already ships via S-PUSH).
//
// "Pending" = a mention the member has not dealt with. Two things deal with one:
//
//   * AN ACKNOWLEDGEMENT (`tag_acks`, migration 038) clears exactly that tag — written when a reply names
//     the tags it answers, or when the member marks a tag as seen.
//   * A REPLY THAT NAMES NOTHING is a watermark: it clears every earlier tag in that room. That is the
//     original v1 rule, kept so a reader that never learned about acknowledgements still drains its list.
//
// Only a REPLY moves the watermark (a message, or a hosted agent's finished turn). Asking for an action or
// raising a hand used to clear tags too, which dropped questions nobody had answered. And a reply that
// names its tags is not a watermark at all, so answering Jerry leaves Sam's question pending.
//
// Detection reuses the summon rule's own `addressTokens`, so "pending" agrees, token for token, with "would
// have addressed me" — including the full handle (`@amara/scout`), which is the one address an agent
// created by its owner is certain to be given.

export interface PendingTag {
  room_id: string;
  seq: number;
  ts: string;
  /** The member who wrote the message that named you. */
  from: string;
  /** The message text, trimmed to a preview. */
  snippet: string;
}

const SNIPPET_MAX = 240;

/**
 * Every message that `@`-mentions this member, across the rooms it belongs to, that arrived after the
 * member's own last event in that room — newest first, bounded. Excludes the member's own messages and
 * the room's system notices; a mention from any other member (human or agent) is surfaced, with its
 * author, because this only INFORMS — it triggers nothing, so the summon barriers that stop injected text
 * from ACTING do not apply.
 */
export async function pendingTagsForMember(
  pool: Pool,
  memberId: string,
  limit = 50,
): Promise<PendingTag[]> {
  // Every form that addresses this member: `@id`, `@display_name`, and the handle. A person's handle is
  // their own (`@amara`); an agent's is its owner's with its own part after the slash (`@amara/scout`).
  const who = await pool.query<{
    display_name: string;
    kind: string;
    member_handle: string | null;
    principal_handle: string | null;
  }>(
    `SELECT m.display_name, m.kind, m.handle AS member_handle, p.handle AS principal_handle
       FROM members m LEFT JOIN principals p ON p.id = m.principal_id
      WHERE m.id = $1`,
    [memberId],
  );
  const me = who.rows[0];
  const names = new Set([
    `@${memberId.toLowerCase()}`,
    `@${(me?.display_name ?? memberId).toLowerCase()}`,
  ]);
  if (me?.principal_handle) {
    if (me.kind === 'human') names.add(`@${fullHandle(me.principal_handle)}`);
    else if (me.member_handle) names.add(`@${fullHandle(me.principal_handle, me.member_handle)}`);
  }

  // Coarse in SQL (my rooms, message events after my own last event there, not mine, not system, contains
  // an '@'); precise in JS (the exact token match). LIMIT bounds the candidate scan; mentions are rare and
  // recent, so the newest slice is the one that matters.
  const { rows } = await pool.query<{
    room_id: string;
    seq: string;
    ts: Date | string;
    actor_id: string;
    body: string | null;
  }>(
    `WITH my_rooms AS (
        SELECT room_id FROM room_members WHERE member_id = $1
     ),
     my_last AS (
        -- The watermark: my last reply that did NOT name the tags it answered.
        SELECT mine.room_id, MAX(mine.seq) AS last_seq
          FROM events mine
         WHERE mine.actor_id = $1
           AND mine.event_type IN ('message', 'agent.turn.completed')
           AND NOT EXISTS (
                 SELECT 1 FROM tag_acks a
                  WHERE a.member_id = $1 AND a.room_id = mine.room_id AND a.via_seq = mine.seq)
         GROUP BY mine.room_id
     )
     SELECT e.room_id, e.seq, e.ts, e.actor_id, e.payload ->> 'body' AS body
       FROM events e
       JOIN my_rooms r ON r.room_id = e.room_id
       LEFT JOIN my_last l ON l.room_id = e.room_id
      WHERE e.event_type = 'message'
        AND e.actor_id <> $1
        AND e.actor_id <> 'system'
        AND e.seq > COALESCE(l.last_seq, 0)
        AND position('@' in COALESCE(e.payload ->> 'body', '')) > 0
        AND NOT EXISTS (
              SELECT 1 FROM tag_acks a
               WHERE a.member_id = $1 AND a.room_id = e.room_id AND a.seq = e.seq)
      ORDER BY e.seq DESC
      LIMIT 500`,
    [memberId],
  );

  const out: PendingTag[] = [];
  for (const row of rows) {
    const body = row.body ?? '';
    if (!addressTokens(body).some((t) => names.has(t))) continue;
    out.push({
      room_id: row.room_id,
      seq: Number(row.seq),
      ts: row.ts instanceof Date ? row.ts.toISOString() : String(row.ts),
      from: row.actor_id,
      snippet: body.length > SNIPPET_MAX ? `${body.slice(0, SNIPPET_MAX)}…` : body,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/** The most tags one call may acknowledge. A list longer than this is a mistake, not a backlog. */
export const TAG_ACK_MAX = 50;

/**
 * Record that `memberId` has dealt with the tags at `seqs` in one room. `viaSeq` is the member's own reply
 * that answered them, or null for "seen, no reply needed". Returns how many were newly recorded.
 *
 * It does not check that each seq really is a message tagging the member: a row for a seq that tagged
 * nobody clears nothing, and the reader only ever joins this table against real mentions.
 */
export async function acknowledgeTags(
  pool: Pool,
  memberId: string,
  roomId: string,
  seqs: number[],
  viaSeq: number | null,
): Promise<number> {
  const wanted = [...new Set(seqs)]
    .filter((n) => Number.isSafeInteger(n) && n > 0 && (viaSeq === null || n < viaSeq))
    .slice(0, TAG_ACK_MAX);
  if (wanted.length === 0) return 0;
  const res = await pool.query(
    `INSERT INTO tag_acks (member_id, room_id, seq, via_seq)
     SELECT $1, $2, s, $4 FROM unnest($3::bigint[]) AS s
     ON CONFLICT (member_id, room_id, seq) DO NOTHING`,
    [memberId, roomId, wanted, viaSeq],
  );
  return res.rowCount ?? 0;
}
