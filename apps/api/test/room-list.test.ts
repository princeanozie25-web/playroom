import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AGENT_FACES } from '@playroom/shared';
import { LAST_LINE_MAX_CHARS } from '../src/attention.js';
import { issueCredential } from '../src/credentials.js';
import { admitMember, appendMessage } from '../src/events.js';
import { httpCreateRoom, startTestServer, testPool, type TestServer } from './support.js';

/**
 * ═══ THE LIST OF ROOMS ═══
 *
 * After signing in, a person sees their rooms as conversations: who is in each, the last thing
 * said, and a dot where something is new to them. These hold what that list is allowed to claim:
 *
 *   - the last thing said is somebody speaking, never the room's own notices or its bookkeeping
 *   - "new to you" needs a reading position; without one there is no dot, because it would be a guess
 *   - your own words are never new to you
 *   - a reading position only moves forward, never past what has happened, and only in your rooms
 */

const pool = testPool();
const tag = randomUUID().slice(0, 8);
const principalA = `principal:rl-${tag}-a`;
const principalB = `principal:rl-${tag}-b`;
const a = `rla-${tag}`;
const b = `rlb-${tag}`;
const roomId = `rl-${tag}`;
const emptyRoom = `rl-${tag}-empty`;
const creds: string[] = [];
let server: TestServer;
let tokenA = '';
let tokenB = '';

interface Room {
  id: string;
  members: Array<{ id: string; kind: string; display_name: string; face: string | null }>;
  last: { seq: number; author: string; text: string; at: string } | null;
  unread: boolean;
}

const json = (t: string): Record<string, string> => ({
  authorization: `Bearer ${t}`,
  'content-type': 'application/json',
});

async function credentialFor(memberId: string): Promise<string> {
  const issued = await issueCredential(pool, memberId, 'room list test');
  creds.push(issued.id);
  return issued.token;
}

async function room(token: string, id = roomId): Promise<Room> {
  const view = (await (
    await fetch(`${server.httpBase}/attention`, { headers: json(token) })
  ).json()) as { rooms: Room[] };
  const found = view.rooms.find((r) => r.id === id);
  if (!found) throw new Error(`room ${id} is not in this view`);
  return found;
}

async function say(token: string, body: string): Promise<void> {
  const res = await fetch(`${server.httpBase}/rooms/${roomId}/messages`, {
    method: 'POST',
    headers: json(token),
    body: JSON.stringify({ body }),
  });
  expect(res.status).toBeLessThan(300);
}

const read = (token: string, id: string, seq: unknown): Promise<Response> =>
  fetch(`${server.httpBase}/rooms/${id}/read`, {
    method: 'POST',
    headers: json(token),
    body: JSON.stringify({ seq }),
  });

beforeAll(async () => {
  server = await startTestServer();
  await pool.query(
    `INSERT INTO principals (id, display_name, ordinal) VALUES ($1, 'A', 920), ($2, 'B', 921)`,
    [principalA, principalB],
  );
  await pool.query(
    `INSERT INTO members (id, kind, display_name, principal_id, adapter_id) VALUES
       ($1, 'human', $2, $3, NULL), ($4, 'human', $5, $6, NULL)`,
    [a, `Amara ${tag}`, principalA, b, `Bola ${tag}`, principalB],
  );
  tokenA = await credentialFor(a);
  tokenB = await credentialFor(b);
  expect((await httpCreateRoom(server.httpBase, roomId, tokenA)).status).toBe(201);
  expect((await httpCreateRoom(server.httpBase, emptyRoom, tokenA)).status).toBe(201);
  await admitMember(pool, roomId, b);
});

afterAll(async () => {
  await server.close();
  const mine = [principalA, principalB];
  await pool.query(
    `DELETE FROM member_credentials WHERE member_id IN (SELECT id FROM members WHERE principal_id = ANY($1::text[]))`,
    [mine],
  );
  for (const id of creds) await pool.query('DELETE FROM member_credentials WHERE id = $1', [id]);
  for (const id of [roomId, emptyRoom]) {
    await pool.query('DELETE FROM events WHERE room_id = $1', [id]);
    await pool.query('DELETE FROM room_members WHERE room_id = $1', [id]);
    await pool.query('DELETE FROM rooms WHERE id = $1', [id]);
  }
  await pool.query('DELETE FROM members WHERE principal_id = ANY($1::text[])', [mine]);
  await pool.query('DELETE FROM principals WHERE id = ANY($1::text[])', [mine]);
  await pool.end();
});

describe('a room in the list', () => {
  it('that nobody has spoken in has no last line and no dot', async () => {
    const r = await room(tokenA, emptyRoom);
    expect(r.last).toBeNull();
    expect(r.unread).toBe(false);
    expect(r.members.map((m) => m.id)).toEqual([a]);
  });

  it('shows who is in it, people first, and an agent with the face its owner chose', async () => {
    const made = (await (
      await fetch(`${server.httpBase}/agents`, {
        method: 'POST',
        headers: json(tokenA),
        body: JSON.stringify({ name: `Scout ${tag}` }),
      })
    ).json()) as { agent: { id: string } };
    await fetch(`${server.httpBase}/agents/${made.agent.id}/face`, {
      method: 'POST',
      headers: json(tokenA),
      body: JSON.stringify({ face: AGENT_FACES[1] }),
    });
    await fetch(`${server.httpBase}/rooms/${roomId}/members`, {
      method: 'POST',
      headers: json(tokenA),
      body: JSON.stringify({ member: made.agent.id }),
    });
    const r = await room(tokenA);
    expect(r.members.map((m) => m.kind)).toEqual(['human', 'human', 'agent']);
    expect(r.members[2]).toMatchObject({ id: made.agent.id, face: AGENT_FACES[1] });
    expect(r.members[0].face).toBeNull();
  });

  it('shows the last thing somebody said, cut to a line, and never the room’s own notices', async () => {
    await say(tokenB, 'x'.repeat(LAST_LINE_MAX_CHARS + 50));
    expect((await room(tokenA)).last?.text).toHaveLength(LAST_LINE_MAX_CHARS);
    await say(tokenB, 'She’s ordered six bags of compost.');
    await appendMessage(pool, roomId, 'system', `sys-${randomUUID()}`, 'A notice from the room.');
    const r = await room(tokenA);
    expect(r.last).toMatchObject({ author: b, text: 'She’s ordered six bags of compost.' });
    expect(Number.isNaN(Date.parse(r.last!.at))).toBe(false);
  });
});

describe('what is new to you', () => {
  it('is nothing until you have a reading position: a dot would be a guess', async () => {
    expect((await room(tokenA)).unread).toBe(false);
  });

  it('is what someone else said after you last looked, and never your own words', async () => {
    const seen = (await room(tokenA)).last!.seq;
    expect((await read(tokenA, roomId, seen)).status).toBe(200);
    expect((await room(tokenA)).unread).toBe(false);

    await say(tokenB, 'Is Nan coming?');
    expect((await room(tokenA)).unread).toBe(true);

    // The one who said it has a position too, and it is still not new to them.
    expect((await read(tokenB, roomId, seen)).status).toBe(200);
    expect((await room(tokenB)).unread).toBe(false);

    // Looking clears it.
    await read(tokenA, roomId, (await room(tokenA)).last!.seq);
    expect((await room(tokenA)).unread).toBe(false);
    await say(tokenA, 'She is.');
    expect((await room(tokenA)).unread).toBe(false);
    expect((await room(tokenB)).unread).toBe(true);
  });
});

describe('a reading position', () => {
  it('only moves forward, and never past the newest thing in the room', async () => {
    const top = (await room(tokenA)).last!.seq;
    const now = ((await (await read(tokenA, roomId, top)).json()) as { seq: number }).seq;
    const back = ((await (await read(tokenA, roomId, 1)).json()) as { seq: number }).seq;
    expect(back).toBe(now);
    const far = ((await (await read(tokenA, roomId, 9_000_000)).json()) as { seq: number }).seq;
    expect(far).toBeGreaterThanOrEqual(now);
    expect(far).toBeLessThan(9_000_000);
    // So a later message is still new, whatever was claimed.
    await say(tokenB, 'Good.');
    expect((await room(tokenA)).unread).toBe(true);
  });

  it('needs a credential, a whole number, and a room you are in', async () => {
    const none = await fetch(`${server.httpBase}/rooms/${roomId}/read`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ seq: 1 }),
    });
    expect(none.status).toBe(401);
    for (const bad of [-1, 1.5, '3', null, undefined]) {
      expect((await read(tokenA, roomId, bad)).status, String(bad)).toBe(400);
    }
    // A room you are not in answers exactly as one that does not exist.
    const notIn = await read(tokenB, emptyRoom, 1);
    const missing = await read(tokenB, `no-such-${tag}`, 1);
    expect(notIn.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(Object.keys((await notIn.json()) as object).sort()).toEqual(
      Object.keys((await missing.json()) as object).sort(),
    );
  });
});
