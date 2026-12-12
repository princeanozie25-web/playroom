import type { Pool } from 'pg';
import {
  fullHandle,
  ERROR_HANDLE_ALREADY_CLAIMED,
  ERROR_HANDLE_INVALID,
  ERROR_HANDLE_NOT_ALLOWED,
  ERROR_HANDLE_TAKEN,
  handlePartFrom,
  handlePartProblem,
  handleProblemSentence,
} from '@playroom/shared';

/**
 * CLAIMING A HANDLE.
 *
 * A person claims one handle for themselves, once. In the same act every agent they own gets its
 * name after theirs: `amara` makes `scout[amara]`. The agent's own part is taken from its display name,
 * because that is the name the room already calls it by; where two of one owner's agents would
 * land on the same part, or the name yields nothing usable, the agent's member id is used instead,
 * so the claim never fails on an agent and never invents a name.
 *
 * WHO MAY: a human member whose principal is not a guest seat. An agent cannot name its owner, and
 * a guest seat is a place at one table, not a standing identity — letting it claim a permanent
 * address is a separate decision that has not been taken.
 *
 * ONCE: there is no route that changes a handle. An address other people have learned to tag keeps
 * meaning the same owner, and a released handle would be the cheapest impersonation there is.
 *
 * One transaction. Uniqueness is decided by the database's index, not by a check made a moment
 * earlier, so two people claiming the same handle at the same instant get one winner and one
 * plain refusal.
 */

export type ClaimResult =
  | { ok: true; handle: string; agents: Array<{ id: string; handle: string }> }
  | { ok: false; refusal: { code: string; message: string } };

const refuse = (code: string, message: string): ClaimResult => ({
  ok: false,
  refusal: { code, message },
});

export async function claimHandle(pool: Pool, memberId: string, raw: string): Promise<ClaimResult> {
  const wanted = raw.trim().toLowerCase().replace(/^@/, '');
  const problem = handlePartProblem(wanted);
  if (problem) return refuse(ERROR_HANDLE_INVALID, handleProblemSentence(problem));

  const who = await pool.query<{
    kind: 'human' | 'agent';
    principal_id: string;
    guest: boolean;
    handle: string | null;
  }>(
    `SELECT m.kind, m.principal_id, p.guest, p.handle
       FROM members AS m JOIN principals AS p ON p.id = m.principal_id
      WHERE m.id = $1`,
    [memberId],
  );
  const me = who.rows[0];
  if (!me || me.kind !== 'human' || me.guest) {
    return refuse(
      ERROR_HANDLE_NOT_ALLOWED,
      'only a person with their own Playroom identity can claim a handle',
    );
  }
  if (me.handle) {
    return refuse(
      ERROR_HANDLE_ALREADY_CLAIMED,
      `you already have the handle @${me.handle}, and a handle is not changed once claimed`,
    );
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // `AND handle IS NULL` is the once-only rule at the point of writing: a second claim racing this
    // one updates no row.
    const claimed = await client.query(
      'UPDATE principals SET handle = $1 WHERE id = $2 AND handle IS NULL',
      [wanted, me.principal_id],
    );
    if (claimed.rowCount !== 1) {
      await client.query('ROLLBACK');
      return refuse(
        ERROR_HANDLE_ALREADY_CLAIMED,
        'you already have a handle, and a handle is not changed once claimed',
      );
    }

    const owned = await client.query<{ id: string; display_name: string }>(
      `SELECT id, display_name FROM members
        WHERE principal_id = $1 AND kind = 'agent' AND handle IS NULL
        ORDER BY id`,
      [me.principal_id],
    );
    const taken = new Set<string>();
    const agents: Array<{ id: string; handle: string }> = [];
    for (const agent of owned.rows) {
      const fromName = handlePartFrom(agent.display_name);
      const fromId = handlePartFrom(agent.id);
      const part =
        fromName && !taken.has(fromName) ? fromName : fromId && !taken.has(fromId) ? fromId : null;
      // An agent with no usable name is left without a handle rather than given a made-up one. It
      // stays addressable by its id and display name, as before.
      if (!part) continue;
      taken.add(part);
      await client.query('UPDATE members SET handle = $1 WHERE id = $2', [part, agent.id]);
      // Built by the one function that knows the shape, so a claim and a roster can never disagree.
      agents.push({ id: agent.id, handle: fullHandle(wanted, part) ?? part });
    }
    await client.query('COMMIT');
    return { ok: true, handle: wanted, agents };
  } catch (err) {
    await client.query('ROLLBACK');
    // The unique index on principals.handle: someone else holds it.
    if (err && typeof err === 'object' && (err as { code?: string }).code === '23505') {
      return refuse(ERROR_HANDLE_TAKEN, `@${wanted} is already someone's handle`);
    }
    throw err;
  } finally {
    client.release();
  }
}
