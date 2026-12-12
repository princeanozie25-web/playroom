import type { Pool } from 'pg';
import { fullHandle } from '@playroom/shared';
import { CONNECTED_ADAPTER_ID } from './agents.js';
import { decisionExpiryMs } from './decisions.js';
import { memberRecord, principalOf } from './members.js';

/**
 * WHAT NEEDS YOU, WHAT IS WORKING, WHAT IS DONE — ACROSS EVERY ROOM YOU ARE IN.
 *
 * A person in three rooms had to open three rooms to learn whether anything was waiting on them. The
 * phone gets a push per decision, but a push is a moment; this is the standing answer to "is anything
 * waiting on me?", read from the same log the rooms render from.
 *
 * READ-ONLY, AND ONLY ABOUT THE CALLER. Every query joins through `room_members` on the caller's own
 * member id, so nothing from a room they are not in can appear. Nothing here is stored: each group
 * is derived from events, exactly as a decision's status is (decisions.ts), so this view cannot
 * disagree with the room it points into.
 *
 * WHAT IT DELIBERATELY LEAVES OUT: the content of a held write. The row says what is being asked and
 * where it would go; the full text is on the approval card in the room, which is the one place a
 * signature can be given. A summary screen that showed half a message would invite signing on half.
 */

/** What approving would do, in outline. Mirrors the card's three cases without the body. */
export type AttentionEffect =
  | { kind: 'write'; medium: string; target: string }
  | { kind: 'summon'; member: string }
  | { kind: 'record'; resource: string };

export interface NeedsYouItem {
  room_id: string;
  room_title: string;
  decision_id: string;
  action: string;
  /** The member whose badge was checked. */
  subject: string;
  requested_by: string;
  asked_at: string;
  /** When the chance to sign runs out. After this the action must be requested again. */
  expires_at: string;
  effect: AttentionEffect;
}

export interface WorkingItem {
  room_id: string;
  room_title: string;
  /** The agent that is replying. */
  member: string;
  started_at: string;
}

export interface DoneItem {
  room_id: string;
  room_title: string;
  decision_id: string;
  action: string;
  resolution: string;
  signed_by: string;
  answered_at: string;
}

export interface RoomItem {
  id: string;
  title: string;
  /** The newest event in the room, or null for a room nothing has happened in. */
  last_activity: string | null;
  /** Whether the caller created this room, and so may add their agents to it. */
  owned: boolean;
}

export interface AttentionView {
  member_id: string;
  /** The caller's own handle (their owner's, for an agent), or null if none is claimed. */
  handle: string | null;
  /** Whether this caller may claim one: a person with a standing identity and no handle yet. */
  can_claim_handle: boolean;
  /** The full handle of every member this view mentions that has one, by member id. */
  handles: Record<string, string>;
  /** The agents that belong to the caller's own principal, with the address each answers to. */
  my_agents: Array<{
    id: string;
    display_name: string;
    handle: string | null;
    /** The face its owner chose, or null for the robot every agent starts with. */
    face: string | null;
    /** True for an agent its owner runs on their own assistant; false for one hosted here. */
    owner_run: boolean;
  }>;
  /** Whether the caller may create agents: a person with a standing identity. */
  can_create_agents: boolean;
  needs_you: NeedsYouItem[];
  working: WorkingItem[];
  done: DoneItem[];
  rooms: RoomItem[];
  /**
   * Display names for every member id this view mentions, so a screen can say "Claude" and not
   * `claude-main` without a second request. Ids with no member record are simply absent.
   */
  names: Record<string, string>;
}

/** A turn that started this long ago and never finished is treated as gone, not as still working. */
const WORKING_WINDOW = '10 minutes';
/** How far back "done" looks. A day: long enough to cover being away, short enough to stay a glance. */
const DONE_WINDOW = '24 hours';
/** Free text from a request is bounded before it leaves, whatever length it was stored at. */
const SHOWN_MAX = 512;

const iso = (v: Date | string): string => (v instanceof Date ? v : new Date(v)).toISOString();
const shown = (v: unknown): string => String(v ?? '').slice(0, SHOWN_MAX);

interface DecisionPayloadRow {
  decision_id: string;
  action: string;
  subject: string;
  requested_by: string;
  resource: string;
  pending_action?:
    | { kind: 'write.perform'; medium: string; target: string }
    | { kind: 'summon.initiate'; member: string };
}

function effectOf(p: DecisionPayloadRow): AttentionEffect {
  const held = p.pending_action;
  if (held?.kind === 'write.perform') {
    return { kind: 'write', medium: shown(held.medium), target: shown(held.target) };
  }
  if (held?.kind === 'summon.initiate') return { kind: 'summon', member: shown(held.member) };
  return { kind: 'record', resource: shown(p.resource) };
}

export async function attentionFor(pool: Pool, memberId: string): Promise<AttentionView> {
  const [me, principal] = await Promise.all([
    memberRecord(pool, memberId),
    principalOf(pool, memberId),
  ]);
  const expiryMs = decisionExpiryMs();

  // NEEDS YOU: co-signs that name this person's principal, unanswered and still inside their window.
  // Only a human can sign (commands/signDecision.ts), so an agent's list is empty by rule, not by
  // accident — the same condition the card applies before it shows a button.
  const needs =
    me?.kind === 'human' && principal
      ? await pool.query<{
          room_id: string;
          title: string;
          ts: Date | string;
          payload: DecisionPayloadRow;
        }>(
          `SELECT d.room_id, r.title, d.ts, d.payload
             FROM events AS d
             JOIN room_members AS rm ON rm.room_id = d.room_id AND rm.member_id = $1
             JOIN rooms AS r ON r.id = d.room_id
            WHERE d.event_type = 'decision'
              AND d.payload ->> 'decision' = 'CO_SIGN'
              AND d.payload ->> 'required_signer' = $2
              AND d.ts > now() - ($3::bigint * interval '1 millisecond')
              AND NOT EXISTS (
                    SELECT 1 FROM events AS x
                     WHERE x.room_id = d.room_id
                       AND x.event_type = 'decision.resolved'
                       AND x.payload ->> 'decision_id' = d.payload ->> 'decision_id'
                  )
            ORDER BY d.ts ASC
            LIMIT 50`,
          [memberId, principal, expiryMs],
        )
      : { rows: [] };

  // WORKING: an agent turn that has started and not finished, in a room this member is in.
  const working = await pool.query<{
    room_id: string;
    title: string;
    actor_id: string;
    ts: Date | string;
  }>(
    `SELECT s.room_id, r.title, s.actor_id, s.ts
       FROM events AS s
       JOIN room_members AS rm ON rm.room_id = s.room_id AND rm.member_id = $1
       JOIN rooms AS r ON r.id = s.room_id
      WHERE s.event_type = 'agent.turn.started'
        AND s.ts > now() - interval '${WORKING_WINDOW}'
        AND NOT EXISTS (
              SELECT 1 FROM events AS c
               WHERE c.room_id = s.room_id
                 AND c.event_type = 'agent.turn.completed'
                 AND c.payload ->> 'turn_id' = s.payload ->> 'turn_id'
            )
      ORDER BY s.ts ASC
      LIMIT 50`,
    [memberId],
  );

  // DONE: decisions answered in the last day, in this member's rooms — theirs or anyone's, because
  // "it was approved while you were away" is exactly what a person comes back wanting to know.
  const done = await pool.query<{
    room_id: string;
    title: string;
    ts: Date | string;
    decision_id: string;
    resolution: string;
    signed_by: string;
    action: string;
  }>(
    `SELECT x.room_id, r.title, x.ts,
            x.payload ->> 'decision_id' AS decision_id,
            x.payload ->> 'resolution' AS resolution,
            x.payload ->> 'signed_by' AS signed_by,
            d.payload ->> 'action' AS action
       FROM events AS x
       JOIN room_members AS rm ON rm.room_id = x.room_id AND rm.member_id = $1
       JOIN rooms AS r ON r.id = x.room_id
       JOIN events AS d
         ON d.room_id = x.room_id
        AND d.event_type = 'decision'
        AND d.payload ->> 'decision_id' = x.payload ->> 'decision_id'
      WHERE x.event_type = 'decision.resolved'
        AND x.ts > now() - interval '${DONE_WINDOW}'
      ORDER BY x.ts DESC
      LIMIT 20`,
    [memberId],
  );

  const rooms = await pool.query<{
    id: string;
    title: string;
    created_by: string | null;
    last_activity: Date | string | null;
  }>(
    `SELECT r.id, r.title, r.created_by,
            (SELECT max(e.ts) FROM events AS e WHERE e.room_id = r.id) AS last_activity
       FROM rooms AS r
       JOIN room_members AS rm ON rm.room_id = r.id AND rm.member_id = $1
      ORDER BY last_activity DESC NULLS LAST, r.created_at DESC
      LIMIT 100`,
    [memberId],
  );

  const mentioned = new Set<string>([memberId]);
  for (const row of needs.rows) {
    mentioned.add(row.payload.subject);
    mentioned.add(row.payload.requested_by);
    if (row.payload.pending_action?.kind === 'summon.initiate') {
      mentioned.add(row.payload.pending_action.member);
    }
  }
  for (const row of working.rows) mentioned.add(row.actor_id);
  for (const row of done.rows) mentioned.add(row.signed_by);
  const named = await pool.query<{
    id: string;
    kind: 'human' | 'agent';
    display_name: string;
    guest: boolean;
    owner_handle: string | null;
    member_handle: string | null;
  }>(
    `SELECT m.id, m.kind, m.display_name, p.guest,
            p.handle AS owner_handle, m.handle AS member_handle
       FROM members AS m JOIN principals AS p ON p.id = m.principal_id
      WHERE m.id = ANY($1::text[])`,
    [[...mentioned]],
  );
  const names: Record<string, string> = {};
  const handles: Record<string, string> = {};
  let ownHandle: string | null = null;
  let canClaim = false;
  let canOwnAgents = false;
  for (const row of named.rows) {
    names[row.id] = row.display_name;
    const full =
      row.kind === 'human'
        ? fullHandle(row.owner_handle)
        : fullHandle(row.owner_handle, row.member_handle);
    if (full) handles[row.id] = full;
    if (row.id === memberId) {
      ownHandle = row.owner_handle;
      canClaim = row.kind === 'human' && !row.guest && row.owner_handle === null;
      canOwnAgents = row.kind === 'human' && !row.guest;
    }
  }

  // THE CALLER'S OWN AGENTS, wherever they are — the answer to "what is my agent's address?".
  const mine = principal
    ? await pool.query<{
        id: string;
        display_name: string;
        owner_handle: string | null;
        member_handle: string | null;
        adapter_id: string | null;
        face: string | null;
      }>(
        `SELECT m.id, m.display_name, p.handle AS owner_handle, m.handle AS member_handle,
                m.adapter_id, m.face
           FROM members AS m JOIN principals AS p ON p.id = m.principal_id
          WHERE m.principal_id = $1 AND m.kind = 'agent'
          ORDER BY m.display_name, m.id
          LIMIT 100`,
        [principal],
      )
    : { rows: [] };

  return {
    member_id: memberId,
    handle: ownHandle,
    my_agents: mine.rows.map((row) => ({
      id: row.id,
      display_name: row.display_name,
      handle: fullHandle(row.owner_handle, row.member_handle),
      face: row.face,
      owner_run: row.adapter_id === CONNECTED_ADAPTER_ID,
    })),
    can_create_agents: canOwnAgents,
    can_claim_handle: canClaim,
    handles,
    names,
    needs_you: needs.rows.map((row) => ({
      room_id: row.room_id,
      room_title: row.title,
      decision_id: row.payload.decision_id,
      action: shown(row.payload.action),
      subject: row.payload.subject,
      requested_by: row.payload.requested_by,
      asked_at: iso(row.ts),
      expires_at: new Date(new Date(row.ts).getTime() + expiryMs).toISOString(),
      effect: effectOf(row.payload),
    })),
    working: working.rows.map((row) => ({
      room_id: row.room_id,
      room_title: row.title,
      member: row.actor_id,
      started_at: iso(row.ts),
    })),
    done: done.rows.map((row) => ({
      room_id: row.room_id,
      room_title: row.title,
      decision_id: row.decision_id,
      action: shown(row.action),
      resolution: row.resolution,
      signed_by: row.signed_by,
      answered_at: iso(row.ts),
    })),
    rooms: rooms.rows.map((row) => ({
      id: row.id,
      title: row.title,
      last_activity: row.last_activity === null ? null : iso(row.last_activity),
      owned: row.created_by === memberId,
    })),
  };
}
