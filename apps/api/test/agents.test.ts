import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AGENT_FACES, DEFAULT_AGENT_FACE, MessageEvent, agentFace } from '@playroom/shared';
import { summonRuling } from '../src/agent.js';
import { AGENTS_PER_OWNER_MAX } from '../src/agents.js';
import { issueCredential } from '../src/credentials.js';
import { admitMember } from '../src/events.js';
import { loadRoomTokens } from '../src/members.js';
import {
  factoryFor,
  httpCreateRoom,
  scriptedAdapter,
  startTestServer,
  testPool,
  type TestServer,
} from './support.js';

/**
 * ═══ AN AGENT ITS OWNER MADE ═══
 *
 * A person can create an agent of their own and connect their own assistant to it. These tests
 * hold the properties that make that safe to offer:
 *
 *   - only a person with a standing identity can create one, under a name nobody else goes by
 *   - its connection secret is shown once, works as that agent and nothing else, and can be replaced
 *   - a person can add their OWN agents to their own rooms, and nobody else's
 *   - A CREATED AGENT'S WORDS WAKE NOBODY. This is the one that matters most: an agent's id used to
 *     be recognised as an agent's because it was an adapter id, and a created agent's is not.
 */

const pool = testPool();
const tag = randomUUID().slice(0, 8);
const principal = `principal:ag-${tag}`;
const person = `agp-${tag}`;
const otherPrincipal = `principal:ag-${tag}-other`;
const otherPerson = `agp-${tag}-other`;
const roomId = `agents-${tag}`;
const otherRoom = `agents-${tag}-other`;
const name = `Scout ${tag}`;
const creds: string[] = [];
let server: TestServer;
let token = '';
let otherToken = '';
let agentId = '';
let secret = '';

async function credentialFor(memberId: string): Promise<string> {
  const issued = await issueCredential(pool, memberId, 'agents test');
  creds.push(issued.id);
  return issued.token;
}

const json = (t: string): Record<string, string> => ({
  authorization: `Bearer ${t}`,
  'content-type': 'application/json',
});

const create = (t: string, agentName: unknown): Promise<Response> =>
  fetch(`${server.httpBase}/agents`, {
    method: 'POST',
    headers: json(t),
    body: JSON.stringify({ name: agentName }),
  });

async function eventsOf(room: string, type: string): Promise<number> {
  const { rows } = await pool.query<{ n: string }>(
    'SELECT count(*) AS n FROM events WHERE room_id = $1 AND event_type = $2',
    [room, type],
  );
  return Number(rows[0].n);
}

beforeAll(async () => {
  server = await startTestServer({
    // A tag on the hosted agent below runs a scripted turn, never a real one.
    adapterFactory: factoryFor(
      scriptedAdapter('claude-main', [
        { kind: 'text_delta', text: 'ok' },
        { kind: 'done', tokens_in: 1, tokens_out: 1, stop_reason: 'end_turn' },
      ]),
    ),
  });
  await pool.query(
    `INSERT INTO principals (id, display_name, ordinal) VALUES ($1, 'Owner', 910), ($2, 'Other', 911)`,
    [principal, otherPrincipal],
  );
  await pool.query(
    `INSERT INTO members (id, kind, display_name, principal_id, adapter_id) VALUES
       ($1, 'human', $2, $3, NULL), ($4, 'human', $5, $6, NULL)`,
    [person, `Owner ${tag}`, principal, otherPerson, `Other ${tag}`, otherPrincipal],
  );
  token = await credentialFor(person);
  otherToken = await credentialFor(otherPerson);
  expect((await httpCreateRoom(server.httpBase, roomId, token)).status).toBe(201);
  expect((await httpCreateRoom(server.httpBase, otherRoom, otherToken)).status).toBe(201);
});

afterAll(async () => {
  await server.close();
  const mine = [principal, otherPrincipal];
  await pool.query(
    `DELETE FROM member_credentials WHERE member_id IN (SELECT id FROM members WHERE principal_id = ANY($1::text[]))`,
    [mine],
  );
  for (const id of creds) await pool.query('DELETE FROM member_credentials WHERE id = $1', [id]);
  for (const room of [roomId, otherRoom]) {
    await pool.query('DELETE FROM events WHERE room_id = $1', [room]);
    await pool.query('DELETE FROM room_members WHERE room_id = $1', [room]);
    await pool.query('DELETE FROM rooms WHERE id = $1', [room]);
  }
  await pool.query('DELETE FROM members WHERE principal_id = ANY($1::text[])', [mine]);
  await pool.query('DELETE FROM principals WHERE id = ANY($1::text[])', [mine]);
  await pool.end();
});

describe('creating an agent', () => {
  it('needs a credential, and a person: an agent cannot create agents', async () => {
    expect((await fetch(`${server.httpBase}/agents`, { method: 'POST' })).status).toBe(401);
    const sol = await credentialFor('sol');
    const res = await create(sol, `Helper ${tag}`);
    expect(res.status).toBe(403);
    expect(((await res.json()) as { code: string }).code).toBe('agent_not_allowed');
  });

  it('refuses a name that is not plain, and a name another member already goes by', async () => {
    for (const bad of ['', 'x', 'a'.repeat(25), 'bad\nname', 'System', 'Привет']) {
      const res = await create(token, bad);
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
    // The hosted agent's display name and its id, in any capitals: taking either would let a new
    // agent sit on a tag that already means someone else.
    for (const taken of ['Claude', 'CLAUDE', 'claude-main', 'Sol']) {
      const res = await create(token, taken);
      expect(res.status, taken).toBe(409);
      expect(((await res.json()) as { code: string }).code).toBe('agent_name_taken');
    }
  });

  it('creates the agent under its owner and returns a secret that works as that agent only', async () => {
    const res = await create(token, `  ${name}  `);
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as {
      agent: { id: string; display_name: string; handle: string | null };
      secret: string;
      secret_expires_at: string | null;
    };
    agentId = body.agent.id;
    secret = body.secret;
    expect(body.agent.display_name).toBe(name);
    // The owner has claimed no handle, so there is no full address yet.
    expect(body.agent.handle).toBeNull();
    expect(body.secret_expires_at).not.toBeNull();

    const row = await pool.query<{ kind: string; principal_id: string; handle: string }>(
      'SELECT kind, principal_id, handle FROM members WHERE id = $1',
      [agentId],
    );
    expect(row.rows[0]).toMatchObject({
      kind: 'agent',
      principal_id: principal,
      handle: `scout-${tag}`,
    });

    const who = await fetch(`${server.httpBase}/whoami`, { headers: json(secret) });
    expect(await who.json()).toMatchObject({ member_id: agentId, kind: 'agent' });
    // The secret is stored only as a hash.
    const stored = await pool.query<{ n: string }>(
      'SELECT count(*) AS n FROM member_credentials WHERE token_hash = $1',
      [secret],
    );
    expect(Number(stored.rows[0].n)).toBe(0);
  });

  it('refuses a second agent with the same name', async () => {
    expect((await create(token, name)).status).toBe(409);
  });

  it('gets its full address when the owner claims a handle', async () => {
    const handle = `owner-${tag}`;
    const claimed = await fetch(`${server.httpBase}/handle`, {
      method: 'POST',
      headers: json(token),
      body: JSON.stringify({ handle }),
    });
    expect(claimed.status).toBe(201);
    const view = (await (
      await fetch(`${server.httpBase}/attention`, { headers: json(token) })
    ).json()) as { my_agents: Array<{ id: string; handle: string | null }> };
    expect(view.my_agents.find((a) => a.id === agentId)?.handle).toBe(`scout-${tag}[${handle}]`);
  });
});

describe('the connection secret', () => {
  it('can be replaced by the owner: the old one stops at once and the new one works', async () => {
    const res = await fetch(`${server.httpBase}/agents/${agentId}/secret`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const next = ((await res.json()) as { secret: string }).secret;
    expect(next).not.toBe(secret);
    expect((await fetch(`${server.httpBase}/whoami`, { headers: json(secret) })).status).toBe(401);
    expect((await fetch(`${server.httpBase}/whoami`, { headers: json(next) })).status).toBe(200);
    secret = next;
  });

  it('cannot be replaced by anyone else, who learns nothing about whose agent it is', async () => {
    const res = await fetch(`${server.httpBase}/agents/${agentId}/secret`, {
      method: 'POST',
      headers: { authorization: `Bearer ${otherToken}` },
    });
    expect(res.status).toBe(404);
    const missing = await fetch(`${server.httpBase}/agents/ag-does-not-exist/secret`, {
      method: 'POST',
      headers: { authorization: `Bearer ${otherToken}` },
    });
    expect(await res.text()).toBe(await missing.text());
    expect((await fetch(`${server.httpBase}/whoami`, { headers: json(secret) })).status).toBe(200);
  });
});

describe('adding an agent to a room', () => {
  const add = (t: string, room: string, member: string): Promise<Response> =>
    fetch(`${server.httpBase}/rooms/${room}/members`, {
      method: 'POST',
      headers: json(t),
      body: JSON.stringify({ member }),
    });

  it('a person adds their own agent to their own room, and it can then read and speak there', async () => {
    // Before: the agent is not in the room, so the room does not exist as far as it can tell.
    const before = await fetch(`${server.httpBase}/rooms/${roomId}/messages`, {
      method: 'POST',
      headers: json(secret),
      body: JSON.stringify({ body: 'hello' }),
    });
    expect(before.status).toBe(404);

    expect((await add(token, roomId, agentId)).status).toBe(201);
    expect((await add(token, roomId, agentId)).status).toBe(200);

    const after = await fetch(`${server.httpBase}/rooms/${roomId}/messages`, {
      method: 'POST',
      headers: json(secret),
      body: JSON.stringify({ body: 'hello from my own assistant' }),
    });
    expect(after.status).toBeLessThan(300);
  });

  it("refuses someone else's agent, hosted ones included", async () => {
    for (const notMine of ['claude-main', 'sol', person, 'no-such-member']) {
      const res = await add(token, roomId, notMine);
      expect(res.status, notMine).toBe(403);
      expect(((await res.json()) as { code: string }).code).toBe('admit_not_yours');
    }
  });

  it('refuses a room the caller is not in, exactly as a room that does not exist', async () => {
    expect((await add(token, otherRoom, agentId)).status).toBe(404);
    expect((await add(token, `no-such-${tag}`, agentId)).status).toBe(404);
  });

  it('an agent cannot add itself anywhere', async () => {
    expect((await add(secret, roomId, agentId)).status).toBe(403);
  });
});

describe("an agent's face", () => {
  const choose = (t: string, id: string, face: unknown): Promise<Response> =>
    fetch(`${server.httpBase}/agents/${id}/face`, {
      method: 'POST',
      headers: json(t),
      body: JSON.stringify({ face }),
    });

  /** The face the room and Home each report for the agent, which must always agree. */
  async function faceShown(): Promise<string | null> {
    const room = (await (
      await fetch(`${server.httpBase}/rooms/${roomId}/members`, { headers: json(token) })
    ).json()) as { members: Array<{ id: string; face: string | null }> };
    const home = (await (
      await fetch(`${server.httpBase}/attention`, { headers: json(token) })
    ).json()) as { my_agents: Array<{ id: string; face: string | null }> };
    const inRoom = room.members.find((m) => m.id === agentId);
    const onHome = home.my_agents.find((m) => m.id === agentId);
    expect(inRoom).toBeDefined();
    expect(onHome?.face ?? null).toBe(inRoom?.face ?? null);
    return inRoom?.face ?? null;
  }

  it('is nothing until its owner chooses one, which the screen draws as the robot', async () => {
    expect(await faceShown()).toBeNull();
    expect(agentFace(await faceShown())).toBe(DEFAULT_AGENT_FACE);
  });

  it("is its owner's to change, to any face on the list", async () => {
    const other = AGENT_FACES.find((f) => f !== DEFAULT_AGENT_FACE)!;
    const res = await choose(token, agentId, other);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { agent: { face: string } }).agent.face).toBe(other);
    expect(await faceShown()).toBe(other);
  });

  it('refuses anything that is not on the list, and keeps the face it had', async () => {
    const before = await faceShown();
    for (const notAFace of ['💩', 'A', '<b>', 42, '🤖🤖', '']) {
      const res = await choose(token, agentId, notAFace);
      expect(res.status, String(notAFace)).toBe(400);
      expect(((await res.json()) as { code: string }).code).toBe('agent_face_invalid');
    }
    expect(await faceShown()).toBe(before);
  });

  it('cannot be changed by anyone else, who learns nothing about whose agent it is', async () => {
    const before = await faceShown();
    const res = await choose(otherToken, agentId, DEFAULT_AGENT_FACE);
    expect(res.status).toBe(404);
    const missing = await choose(otherToken, 'ag-does-not-exist', DEFAULT_AGENT_FACE);
    expect(await res.text()).toBe(await missing.text());
    // A hosted agent that belongs to somebody else is not theirs either.
    expect((await choose(token, 'claude-main', AGENT_FACES[1])).status).toBe(404);
    // Nor can the agent change its own.
    expect((await choose(secret, agentId, AGENT_FACES[2])).status).toBe(403);
    expect(await faceShown()).toBe(before);
  });

  it('goes back to the robot when the robot, or nothing, is chosen', async () => {
    expect((await choose(token, agentId, DEFAULT_AGENT_FACE)).status).toBe(200);
    expect(await faceShown()).toBeNull();
    expect((await choose(token, agentId, AGENT_FACES[3])).status).toBe(200);
    expect(await faceShown()).toBe(AGENT_FACES[3]);
    expect((await choose(token, agentId, null)).status).toBe(200);
    expect(await faceShown()).toBeNull();
  });

  it('a person has no face to set: the database refuses one on a human member', async () => {
    await expect(
      pool.query('UPDATE members SET face = $2 WHERE id = $1', [person, DEFAULT_AGENT_FACE]),
    ).rejects.toThrow(/members_face_shape/);
  });
});

describe("a created agent's words wake nobody", () => {
  it('its message naming a hosted agent in the same room starts no summon and no turn', async () => {
    // A hosted agent is in the room and WOULD be woken by a person saying this.
    await admitMember(pool, roomId, 'claude-main');
    const summonsBefore = await eventsOf(roomId, 'summon');
    const turnsBefore = await eventsOf(roomId, 'agent.turn.started');

    const res = await fetch(`${server.httpBase}/rooms/${roomId}/messages`, {
      method: 'POST',
      headers: json(secret),
      body: JSON.stringify({ body: '@claude please do this for me, and @claude-main too' }),
    });
    expect(res.status).toBeLessThan(300);
    // Give any deferred work the chance to run before counting.
    await new Promise((r) => setTimeout(r, 300));

    expect(await eventsOf(roomId, 'summon')).toBe(summonsBefore);
    expect(await eventsOf(roomId, 'agent.turn.started')).toBe(turnsBefore);
  });

  it('is ruled agent-authored by the activation boundary itself', async () => {
    await loadRoomTokens(pool, roomId);
    const ruling = summonRuling(
      MessageEvent.parse({
        type: 'event',
        seq: 1,
        room_id: roomId,
        ts: new Date().toISOString(),
        actor_id: agentId,
        event_type: 'message',
        payload: { client_msg_id: 'm', body: '@claude hello' },
      }),
    );
    expect(ruling).toMatchObject({ rule: 'AGENT_AUTHORED', members: [] });
  });

  it('the same words from its owner DO wake the hosted agent, so the test above means something', async () => {
    const before = await eventsOf(roomId, 'summon');
    const res = await fetch(`${server.httpBase}/rooms/${roomId}/messages`, {
      method: 'POST',
      headers: json(token),
      body: JSON.stringify({ body: '@claude please do this for me' }),
    });
    expect(res.status).toBeLessThan(300);
    const end = Date.now() + 5000;
    while ((await eventsOf(roomId, 'summon')) === before && Date.now() < end) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(await eventsOf(roomId, 'summon')).toBe(before + 1);
  });

  it('tagging the created agent tells the room it runs elsewhere, and starts no turn here', async () => {
    const turnsBefore = await eventsOf(roomId, 'agent.turn.started');
    const res = await fetch(`${server.httpBase}/rooms/${roomId}/messages`, {
      method: 'POST',
      headers: json(token),
      body: JSON.stringify({ body: `@${agentId} are you there` }),
    });
    expect(res.status).toBeLessThan(300);
    const end = Date.now() + 5000;
    let told = false;
    while (!told && Date.now() < end) {
      const { rows } = await pool.query<{ body: string }>(
        `SELECT payload ->> 'body' AS body FROM events
          WHERE room_id = $1 AND event_type = 'message' AND actor_id = 'system'`,
        [roomId],
      );
      told = rows.some((r) => r.body.includes("runs on its owner's own assistant"));
      if (!told) await new Promise((r) => setTimeout(r, 50));
    }
    expect(told).toBe(true);
    // No turn was started FOR THE CREATED AGENT. (The hosted agent's turn above is its own.)
    const { rows } = await pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM events
        WHERE room_id = $1 AND event_type = 'agent.turn.started' AND actor_id = $2`,
      [roomId, agentId],
    );
    expect(Number(rows[0].n)).toBe(0);
    expect(await eventsOf(roomId, 'agent.turn.started')).toBeGreaterThanOrEqual(turnsBefore);
  });
});

describe('the cap', () => {
  it(`stops at ${AGENTS_PER_OWNER_MAX} agents per owner`, async () => {
    for (let i = 2; i <= AGENTS_PER_OWNER_MAX; i += 1) {
      expect((await create(token, `Helper ${i} ${tag}`)).status, `agent ${i}`).toBe(201);
    }
    const over = await create(token, `One too many ${tag.slice(0, 4)}`);
    expect(over.status).toBe(409);
    expect(((await over.json()) as { code: string }).code).toBe('agent_limit_reached');
  });
});
