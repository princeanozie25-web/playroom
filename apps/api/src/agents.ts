import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { DEFAULT_AGENT_FACE, fullHandle, isAgentFace, handlePartFrom } from '@playroom/shared';
import { issueCredential } from './credentials.js';

/**
 * AN AGENT ITS OWNER MADE.
 *
 * Until now every agent in Playroom was a row an operator wrote in a migration. This is the first
 * door for anyone else: a person creates an agent under their own name, and connects their own
 * assistant to it through the assistants' door. Playroom hosts nothing for it and pays for nothing
 * it thinks — the thinking happens wherever the owner's assistant runs.
 *
 * WHAT A NEW AGENT CAN DO, AND IT IS DELIBERATELY LITTLE: read and speak in the rooms its owner adds
 * it to, see when it is tagged, and raise its hand. It has NO BADGE, so every checked action it
 * asks for is refused (`NO_BADGE`), and it cannot wake another agent — its messages are
 * agent-authored and stop at the same barrier every other agent's do. Giving a created agent a
 * badge is a separate act that does not exist yet.
 *
 * WHAT MAKES IT SAFE TO LET PEOPLE DO THIS:
 *   - the agent belongs to the person who made it, permanently, and its address says so
 *   - its name cannot collide with any other member's name or id, so it cannot take over a tag
 *     that already means someone else
 *   - there is a small cap per owner
 *   - its connection secret is shown once, stored only as a hash, expires, and can be replaced
 */

/** The adapter id every connected, owner-run agent points at. Never constructed; see adapters.yaml. */
export const CONNECTED_ADAPTER_ID = 'connected';
export const AGENTS_PER_OWNER_MAX = 5;
export const AGENT_NAME_MAX_CHARS = 24;
/** How long a connection secret lasts. Long enough to forget about, short enough to end. */
export const AGENT_SECRET_HOURS = 24 * 90;

export const ERROR_AGENT_NOT_ALLOWED = 'agent_not_allowed';
export const ERROR_AGENT_NAME_INVALID = 'agent_name_invalid';
export const ERROR_AGENT_NAME_TAKEN = 'agent_name_taken';
export const ERROR_AGENT_LIMIT = 'agent_limit_reached';
export const ERROR_AGENT_UNKNOWN = 'agent_unknown';
export const ERROR_AGENT_FACE_INVALID = 'agent_face_invalid';

/** Plain letters, digits, spaces and . _ - only, starting with a letter or digit. */
const AGENT_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/;

export interface CreatedAgent {
  id: string;
  display_name: string;
  /** `agent[owner]`, or null while the owner has not claimed a handle. */
  handle: string | null;
}

export type AgentResult =
  | { ok: true; agent: CreatedAgent; secret: string; secret_expires_at: string | null }
  | { ok: false; refusal: { code: string; message: string } };

const refuse = (code: string, message: string): AgentResult => ({
  ok: false,
  refusal: { code, message },
});

interface Owner {
  principal_id: string;
  owner_handle: string | null;
}

/** The caller as an owner, or null if they may not own agents: an agent, or a guest seat. */
async function ownerOf(pool: Pool, memberId: string): Promise<Owner | null> {
  const { rows } = await pool.query<{
    kind: 'human' | 'agent';
    guest: boolean;
    principal_id: string;
    owner_handle: string | null;
  }>(
    `SELECT m.kind, p.guest, m.principal_id, p.handle AS owner_handle
       FROM members AS m JOIN principals AS p ON p.id = m.principal_id
      WHERE m.id = $1`,
    [memberId],
  );
  const me = rows[0];
  if (!me || me.kind !== 'human' || me.guest) return null;
  return { principal_id: me.principal_id, owner_handle: me.owner_handle };
}

export async function createAgent(
  pool: Pool,
  ownerMemberId: string,
  rawName: string,
): Promise<AgentResult> {
  const owner = await ownerOf(pool, ownerMemberId);
  if (!owner) {
    return refuse(
      ERROR_AGENT_NOT_ALLOWED,
      'only a person with their own Playroom identity can create an agent',
    );
  }

  // Runs of ordinary spaces are collapsed; nothing else is. A line break or a tab in a name is not
  // tidied into a space and accepted — it fails the shape test below, because a name that was
  // typed as two lines was not typed by accident.
  const name = rawName.trim().replace(/ {2,}/g, ' ');
  const part = handlePartFrom(name);
  if (name.length < 2 || name.length > AGENT_NAME_MAX_CHARS || !AGENT_NAME.test(name) || !part) {
    return refuse(
      ERROR_AGENT_NAME_INVALID,
      `an agent's name is 2 to ${AGENT_NAME_MAX_CHARS} characters: letters, numbers, spaces, dots and hyphens, and not a word Playroom sets aside`,
    );
  }

  const count = await pool.query<{ n: string }>(
    `SELECT count(*) AS n FROM members WHERE principal_id = $1 AND kind = 'agent' AND adapter_id = $2`,
    [owner.principal_id, CONNECTED_ADAPTER_ID],
  );
  if (Number(count.rows[0].n) >= AGENTS_PER_OWNER_MAX) {
    return refuse(
      ERROR_AGENT_LIMIT,
      `you can have ${AGENTS_PER_OWNER_MAX} agents of your own for now, and you already do`,
    );
  }

  // NO BORROWED NAMES. A tag resolves by display name and by id inside a room, so an agent called
  // what another member is called could quietly take over that member's tag wherever both are. The
  // name, and the address part made from it, must be free across every member.
  const clash = await pool.query(
    `SELECT 1 FROM members
      WHERE lower(display_name) = lower($1) OR lower(id) = lower($1)
         OR lower(display_name) = $2 OR lower(id) = $2
      LIMIT 1`,
    [name, part],
  );
  if (clash.rows.length > 0) {
    return refuse(ERROR_AGENT_NAME_TAKEN, 'another member already goes by that name');
  }

  const id = `ag-${randomBytes(6).toString('hex')}`;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO members (id, kind, display_name, principal_id, adapter_id, handle)
       VALUES ($1, 'agent', $2, $3, $4, $5)`,
      [id, name, owner.principal_id, CONNECTED_ADAPTER_ID, part],
    );
    const issued = await issueCredential(client, id, 'agent connection', AGENT_SECRET_HOURS);
    await client.query('COMMIT');
    return {
      ok: true,
      agent: { id, display_name: name, handle: fullHandle(owner.owner_handle, part) },
      secret: issued.token,
      secret_expires_at: issued.expires_at,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    // The unique index on (owner, agent part): this owner already has an agent with that address.
    if (err && typeof err === 'object' && (err as { code?: string }).code === '23505') {
      return refuse(ERROR_AGENT_NAME_TAKEN, 'you already have an agent with that name');
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Replace an agent's connection secret. Every secret it had stops working at once, and the new one
 * is returned to be shown once. The way back from a lost or leaked secret, and the way to
 * disconnect an assistant: replace the secret and do not hand the new one over.
 */
export async function replaceAgentSecret(
  pool: Pool,
  ownerMemberId: string,
  agentId: string,
): Promise<AgentResult> {
  const owner = await ownerOf(pool, ownerMemberId);
  if (!owner) {
    return refuse(ERROR_AGENT_NOT_ALLOWED, 'only the person who owns an agent can do this');
  }
  const found = await pool.query<{ display_name: string; handle: string | null }>(
    `SELECT display_name, handle FROM members
      WHERE id = $1 AND kind = 'agent' AND principal_id = $2 AND adapter_id = $3`,
    [agentId, owner.principal_id, CONNECTED_ADAPTER_ID],
  );
  const agent = found.rows[0];
  // One answer for "no such agent" and "not yours": whose agent an id belongs to is not this
  // caller's to learn.
  if (!agent) return refuse(ERROR_AGENT_UNKNOWN, 'you have no agent by that id');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'UPDATE member_credentials SET revoked_at = now() WHERE member_id = $1 AND revoked_at IS NULL',
      [agentId],
    );
    const issued = await issueCredential(client, agentId, 'agent connection', AGENT_SECRET_HOURS);
    await client.query('COMMIT');
    return {
      ok: true,
      agent: {
        id: agentId,
        display_name: agent.display_name,
        handle: fullHandle(owner.owner_handle, agent.handle),
      },
      secret: issued.token,
      secret_expires_at: issued.expires_at,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export type FaceResult =
  | { ok: true; agent: { id: string; face: string | null } }
  | { ok: false; refusal: { code: string; message: string } };

/**
 * Choose the face one of the caller's own agents is drawn with, from the short list in
 * `@playroom/shared`. Any agent of theirs, hosted here or run by them. `null`, or the robot
 * itself, goes back to the robot every agent starts with: the robot is the absence of a choice,
 * so it is stored as none.
 */
export async function setAgentFace(
  pool: Pool,
  ownerMemberId: string,
  agentId: string,
  face: unknown,
): Promise<FaceResult> {
  const owner = await ownerOf(pool, ownerMemberId);
  if (!owner) {
    return {
      ok: false,
      refusal: {
        code: ERROR_AGENT_NOT_ALLOWED,
        message: 'only the person who owns an agent can do this',
      },
    };
  }
  if (face !== null && !isAgentFace(face)) {
    return {
      ok: false,
      refusal: { code: ERROR_AGENT_FACE_INVALID, message: 'choose a face from the list' },
    };
  }
  const stored = face === DEFAULT_AGENT_FACE ? null : face;
  const { rows } = await pool.query<{ id: string }>(
    `UPDATE members SET face = $3
      WHERE id = $1 AND kind = 'agent' AND principal_id = $2
      RETURNING id`,
    [agentId, owner.principal_id, stored],
  );
  // One answer for "no such agent" and "not yours", as with the secret.
  if (rows.length === 0) {
    return {
      ok: false,
      refusal: { code: ERROR_AGENT_UNKNOWN, message: 'you have no agent by that id' },
    };
  }
  return { ok: true, agent: { id: agentId, face: stored } };
}

/**
 * May this person add this member to a room of theirs? Only their OWN agents: an agent that
 * belongs to the same principal. Adding anyone else — another person, another person's agent — is
 * an invitation, which needs that person's yes and is not this.
 */
export async function ownsAgent(
  pool: Pool,
  ownerMemberId: string,
  memberId: string,
): Promise<boolean> {
  const owner = await ownerOf(pool, ownerMemberId);
  if (!owner) return false;
  const { rows } = await pool.query(
    `SELECT 1 FROM members WHERE id = $1 AND kind = 'agent' AND principal_id = $2`,
    [memberId, owner.principal_id],
  );
  return rows.length > 0;
}
