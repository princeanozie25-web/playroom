import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  fullHandle,
  handlePartFrom,
  handlePartProblem,
  MessageEvent,
  RESERVED_HANDLES,
} from '@playroom/shared';
import { addressTokens, setKnownMemberTokens, setRoomTokens, summonRuling } from '../src/agent.js';
import { issueCredential } from '../src/credentials.js';
import { createRoom, admitMember } from '../src/events.js';
import { listRoomMembers, loadRoomTokens } from '../src/members.js';
import { startTestServer, testPool, type TestServer } from './support.js';

/**
 * ═══ HANDLES: @owner FOR A PERSON, @owner/agent FOR THEIR AGENT ═══
 *
 * An agent's address carries its owner's. These tests hold the rules that make that worth
 * something: a handle has a plain shape, is claimed once by a person and never changed, is unique,
 * puts every agent the person owns under it, and works as a tag that means the same agent in any
 * room.
 *
 * The suite brings its own person and agents (one file runs at a time against this database) and
 * removes them afterwards, so nobody else's fixtures gain a permanent handle from a test.
 */

const pool = testPool();
const tag = randomUUID().slice(0, 8);
const principal = `principal:ht-${tag}`;
const person = `ht-${tag}-person`;
const scout = `ht-${tag}-scout`;
const twin = `ht-${tag}-twin`;
const rival = `ht-${tag}-rival`;
const rivalPrincipal = `principal:ht-${tag}-rival`;
const handle = `amara-${tag}`;
const roomId = `handles-${tag}`;
const creds: string[] = [];
let server: TestServer;
let personToken = '';

async function credentialFor(memberId: string): Promise<string> {
  const issued = await issueCredential(pool, memberId, 'handles test');
  creds.push(issued.id);
  return issued.token;
}

function claim(token: string, wanted: unknown): Promise<Response> {
  return fetch(`${server.httpBase}/handle`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ handle: wanted }),
  });
}

beforeAll(async () => {
  server = await startTestServer();
  await pool.query(
    `INSERT INTO principals (id, display_name, ordinal) VALUES ($1, 'Amara', 900), ($2, 'Rival', 901)`,
    [principal, rivalPrincipal],
  );
  // Two agents with the SAME display name under one owner, to exercise the fallback.
  await pool.query(
    `INSERT INTO members (id, kind, display_name, principal_id, adapter_id) VALUES
       ($1, 'human', 'Amara', $2, NULL),
       ($3, 'agent', 'Scout', $2, 'claude-main'),
       ($4, 'agent', 'Scout', $2, 'claude-main'),
       ($5, 'human', 'Rival', $6, NULL)`,
    [person, principal, scout, twin, rival, rivalPrincipal],
  );
  personToken = await credentialFor(person);
});

afterAll(async () => {
  await server.close();
  for (const id of creds) await pool.query('DELETE FROM member_credentials WHERE id = $1', [id]);
  await pool.query('DELETE FROM events WHERE room_id = $1', [roomId]);
  await pool.query('DELETE FROM room_members WHERE room_id = $1', [roomId]);
  await pool.query('DELETE FROM rooms WHERE id = $1', [roomId]);
  await pool.query('DELETE FROM members WHERE principal_id = ANY($1::text[])', [
    [principal, rivalPrincipal],
  ]);
  await pool.query('DELETE FROM principals WHERE id = ANY($1::text[])', [
    [principal, rivalPrincipal],
  ]);
  await pool.end();
});

describe('the shape of a handle', () => {
  it('accepts plain names and says what is wrong with the rest', () => {
    expect(handlePartProblem('amara')).toBeNull();
    expect(handlePartProblem('a1')).toBeNull();
    expect(handlePartProblem('team-7-scout')).toBeNull();
    expect(handlePartProblem('a')).toBe('too_short');
    expect(handlePartProblem('a'.repeat(31))).toBe('too_long');
    for (const bad of ['Amara', '-amara', 'amara-', 'am--ara', 'am ara', 'am/ara', 'am_ara', 'é']) {
      expect(handlePartProblem(bad), bad).not.toBeNull();
    }
    expect(RESERVED_HANDLES.has('system')).toBe(true);
    expect(handlePartProblem('playroom')).toBe('reserved');
  });

  it('makes a candidate from a display name, or nothing when there is nothing to use', () => {
    expect(handlePartFrom('Claude')).toBe('claude');
    expect(handlePartFrom('  My  Agent 2 ')).toBe('my-agent-2');
    expect(handlePartFrom('!!!')).toBeNull();
    expect(handlePartFrom('System')).toBeNull();
  });

  it('joins an agent under its owner, and has no handle without an owner', () => {
    expect(fullHandle('amara')).toBe('amara');
    expect(fullHandle('amara', 'scout')).toBe('scout[amara]');
    expect(fullHandle(null, 'scout')).toBeNull();
    expect(fullHandle('amara', null)).toBeNull();
  });
});

describe('claiming a handle', () => {
  it('needs a credential', async () => {
    const res = await fetch(`${server.httpBase}/handle`, { method: 'POST' });
    expect(res.status).toBe(401);
  });

  it('refuses text that is not a handle, with a sentence a person can act on', async () => {
    const res = await claim(personToken, 'No Spaces Allowed');
    expect(res.status).toBe(400);
    const body = (await res.json()) as { code: string; message: string };
    expect(body.code).toBe('handle_invalid');
    expect(body.message).toMatch(/lowercase/);
    expect((await claim(personToken, 'system')).status).toBe(400);
  });

  it('refuses an agent: an agent cannot name its owner', async () => {
    const res = await claim(await credentialFor(scout), `robot-${tag}`);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe('handle_not_allowed');
  });

  it('gives the person their handle and puts every agent they own under it', async () => {
    const res = await claim(personToken, `@${handle.toUpperCase()}`);
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      handle: string;
      agents: Array<{ id: string; handle: string }>;
    };
    // A leading @ and capitals are how people type; what is stored is the plain lowercase handle.
    expect(body.handle).toBe(handle);
    // Two agents called "Scout": the first takes the name, the second falls back to its own id.
    expect(body.agents).toEqual([
      { id: scout, handle: `scout[${handle}]` },
      { id: twin, handle: `${twin}[${handle}]` },
    ]);
  });

  it('does not change a handle once claimed', async () => {
    const res = await claim(personToken, `other-${tag}`);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe('handle_already_claimed');
    const { rows } = await pool.query<{ handle: string }>(
      'SELECT handle FROM principals WHERE id = $1',
      [principal],
    );
    expect(rows[0].handle).toBe(handle);
  });

  it('refuses a handle someone else holds', async () => {
    const res = await claim(await credentialFor(rival), handle);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe('handle_taken');
  });

  it('shows the handle wherever the person and their agents are described', async () => {
    const who = await fetch(`${server.httpBase}/whoami`, {
      headers: { authorization: `Bearer ${personToken}` },
    });
    expect(((await who.json()) as { owner_handle: string }).owner_handle).toBe(handle);

    await createRoom(pool, roomId, 'Handles', person);
    await admitMember(pool, roomId, scout);
    const members = await listRoomMembers(pool, roomId);
    expect(members.find((m) => m.id === person)?.handle).toBe(handle);
    expect(members.find((m) => m.id === scout)?.handle).toBe(`scout[${handle}]`);

    const view = await fetch(`${server.httpBase}/attention`, {
      headers: { authorization: `Bearer ${personToken}` },
    });
    const attention = (await view.json()) as { handle: string; can_claim_handle: boolean };
    expect(attention.handle).toBe(handle);
    expect(attention.can_claim_handle).toBe(false);
  });
});

describe('a full handle is a tag', () => {
  const message = (body: string) =>
    MessageEvent.parse({
      type: 'event',
      seq: 1,
      room_id: roomId,
      ts: new Date().toISOString(),
      actor_id: person,
      event_type: 'message',
      payload: { client_msg_id: 'm', body },
    });

  it('reads @agent[owner] as one address and leaves every other form as it was', () => {
    expect(addressTokens('hey @scout[amara], look')).toEqual(['@scout[amara]']);
    expect(addressTokens('(@scout[amara])')).toEqual(['@scout[amara]']);
    expect(addressTokens('[see @sol]')).toEqual(['@sol']);
    expect(addressTokens('@Scout[Amara] and @scout')).toEqual(['@scout[amara]', '@scout']);
    // Only a well-formed owner is taken into the address. Anything else leaves the plain tag.
    expect(addressTokens('@scout[] @scout[a b]')).toEqual(['@scout', '@scout']);
    expect(addressTokens('@claude and @sol')).toEqual(['@claude', '@sol']);
    expect(addressTokens('see/@sol')).toEqual(['@sol']);
    expect(addressTokens('@claude/@sol')).toEqual(['@claude', '@sol']);
    expect(addressTokens('mail a@b.com')).toEqual([]);
  });

  it('wakes the agent that holds the handle, in a room it is in', async () => {
    await loadRoomTokens(pool, roomId);
    const ruling = summonRuling(message(`@scout[${handle}] can you check this`));
    expect(ruling).toMatchObject({ rule: 'ACTIVATED', members: [scout] });
  });

  it('says "not in this room" for a real handle whose agent is elsewhere', () => {
    setRoomTokens(roomId, [{ id: 'here', display_name: 'Here', kind: 'agent', handle: 'here[x]' }]);
    setKnownMemberTokens([
      { id: 'here', display_name: 'Here', kind: 'agent', handle: 'here[x]' },
      { id: 'away', display_name: 'Away', kind: 'agent', handle: 'away[y]' },
    ]);
    expect(summonRuling(message('@away[y] hello'))).toMatchObject({
      rule: 'NOT_IN_ROOM',
      elsewhere: ['@away[y]'],
    });
  });

  it('still reads @name/word as a plain tag when nobody holds that full handle', () => {
    setRoomTokens(roomId, [{ id: 'claude-main', display_name: 'Claude', kind: 'agent' }]);
    setKnownMemberTokens([{ id: 'claude-main', display_name: 'Claude', kind: 'agent' }]);
    expect(summonRuling(message('@claude/sol please'))).toMatchObject({
      rule: 'ACTIVATED',
      members: ['claude-main'],
    });
    // The same for a bracket nobody's handle carries: the name before it is still a tag.
    expect(summonRuling(message('@claude[notes] please'))).toMatchObject({
      rule: 'ACTIVATED',
      members: ['claude-main'],
    });
  });

  it('never lets a person be woken by their handle: only agents are addressable', () => {
    setRoomTokens(roomId, [{ id: 'p', display_name: 'P', kind: 'human', handle: 'amara' }]);
    setKnownMemberTokens([{ id: 'p', display_name: 'P', kind: 'human', handle: 'amara' }]);
    expect(summonRuling(message('@amara hello')).rule).toBe('UNKNOWN_MEMBER');
  });
});
