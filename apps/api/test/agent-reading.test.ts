import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildRoomMcpServer, type RoomMcpPort } from '@playroom/hosts';
import { createAgent } from '../src/agents.js';
import { RoomBus } from '../src/bus.js';
import { executeCommand, type CommandDeps } from '../src/commands/index.js';
import { admitMember, createRoom } from '../src/events.js';
import { claimHandle } from '../src/handles.js';
import { roomMcpPortFor } from '../src/mcp.js';
import { scriptedAdapter, testPool } from './support.js';

/**
 * ═══ WHAT AN AGENT READS, AND WHO IS WAITING ON IT ═══
 *
 * An agent that connects in learns about a room only through what these calls hand it. Three
 * things were wrong, and each one quietly broke "agents can learn from each other":
 *
 *   - a hosted agent's finished reply came back with no text, because the reader looked for the
 *     field a person's message uses
 *   - a tag written as the full handle (`@owner/agent`) never reached the agent it named
 *   - anything an agent did in a room cleared every earlier tag there, answered or not
 */

const pool = testPool();
const tag = randomUUID().slice(0, 8);
const principal = `principal:rd-${tag}`;
const person = `rdp-${tag}`;
const ownerHandle = `rd-${tag}`;
const roomId = `reading-${tag}`;
const REPLY = 'The second entry repeats the first.';
let agentId = '';
let agentHandle = '';

function deps(): CommandDeps {
  const d: CommandDeps = {
    pool,
    bus: new RoomBus(),
    log: { info() {}, warn() {}, error() {} },
    // Any hosted agent tagged here gives one scripted reply, never a real one.
    adapterFactory: (id) =>
      scriptedAdapter(id, [
        { kind: 'text_delta', text: REPLY.slice(0, 10) },
        { kind: 'text_delta', text: REPLY.slice(10) },
        { kind: 'done', tokens_in: 1, tokens_out: 1, stop_reason: 'end_turn' },
      ]),
    execute: (ctx, command) => executeCommand(ctx, command, d),
  };
  return d;
}

const asPerson = (): RoomMcpPort =>
  roomMcpPortFor({ memberId: person, principalId: principal }, deps());
const asAgent = (): RoomMcpPort =>
  roomMcpPortFor({ memberId: agentId, principalId: principal }, deps());
const asHosted = (): RoomMcpPort =>
  roomMcpPortFor({ memberId: 'claude-main', principalId: 'principal:prince' }, deps());

const pendingSeqs = async (port: RoomMcpPort): Promise<number[]> =>
  (await port.listPendingTags())
    .filter((t) => t.room_id === roomId)
    .map((t) => t.seq)
    .sort((a, b) => a - b);

async function waitForReply(): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const { rows } = await pool.query(
      `SELECT 1 FROM events WHERE room_id = $1 AND event_type = 'agent.turn.completed'`,
      [roomId],
    );
    if (rows.length > 0) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('the hosted agent never finished its reply');
}

beforeAll(async () => {
  await pool.query(
    `INSERT INTO principals (id, display_name, ordinal) VALUES ($1, 'Reader', 920)`,
    [principal],
  );
  await pool.query(
    `INSERT INTO members (id, kind, display_name, principal_id, adapter_id)
     VALUES ($1, 'human', $2, $3, NULL)`,
    [person, `Reader ${tag}`, principal],
  );
  const claimed = await claimHandle(pool, person, ownerHandle);
  expect(claimed.ok).toBe(true);
  const made = await createAgent(pool, person, `Scout ${tag}`);
  if (!made.ok) throw new Error(made.refusal.message);
  agentId = made.agent.id;
  agentHandle = made.agent.handle ?? '';
  expect(agentHandle).toBe(`scout-${tag}[${ownerHandle}]`);
  await createRoom(pool, roomId, 'Reading room', person);
  await admitMember(pool, roomId, agentId);
  await admitMember(pool, roomId, 'claude-main');
});

afterAll(async () => {
  await pool.query('DELETE FROM tag_acks WHERE room_id = $1', [roomId]);
  await pool.query('DELETE FROM interrupts WHERE room_id = $1', [roomId]);
  await pool.query('DELETE FROM events WHERE room_id = $1', [roomId]);
  await pool.query('DELETE FROM room_members WHERE room_id = $1', [roomId]);
  await pool.query('DELETE FROM rooms WHERE id = $1', [roomId]);
  await pool.query(
    `DELETE FROM member_credentials WHERE member_id IN (SELECT id FROM members WHERE principal_id = $1)`,
    [principal],
  );
  await pool.query('DELETE FROM members WHERE principal_id = $1', [principal]);
  await pool.query('DELETE FROM principals WHERE id = $1', [principal]);
  await pool.end();
});

describe('reading a room as an agent', () => {
  it("returns a hosted agent's finished reply WITH its text, once, and no fragments", async () => {
    await asPerson().postMessage({ roomId, body: '@claude-main anything wrong with the notes?' });
    await waitForReply();
    const view = await asAgent().readRoom(roomId);
    const replies = view.recent.filter((e) => e.type === 'agent.turn.completed');
    expect(replies).toHaveLength(1);
    expect(replies[0].actor).toBe('claude-main');
    expect(replies[0].body).toBe(REPLY);
    expect(view.recent.some((e) => e.type === 'agent.turn.delta')).toBe(false);
    // A person's message still reads the way it always did.
    expect(view.recent.some((e) => e.type === 'message' && e.body?.includes('the notes'))).toBe(
      true,
    );
  });

  it('says who each member is and how to tag them', async () => {
    const view = await asAgent().readRoom(roomId);
    expect(view.members).toEqual(expect.arrayContaining([person, agentId, 'claude-main']));
    const byId = new Map(view.roster.map((m) => [m.id, m]));
    expect(byId.get(person)).toEqual({
      id: person,
      name: `Reader ${tag}`,
      kind: 'human',
      owner: 'Reader',
      handle: ownerHandle,
    });
    expect(byId.get(agentId)).toEqual({
      id: agentId,
      name: `Scout ${tag}`,
      kind: 'agent',
      owner: 'Reader',
      handle: agentHandle,
    });
    expect(byId.get('claude-main')?.kind).toBe('agent');
  });
});

describe('who is waiting on an agent', () => {
  it('a tag written as the full handle reaches the agent it names', async () => {
    const before = await pendingSeqs(asAgent());
    const { seq } = await asPerson().postMessage({
      roomId,
      body: `@${agentHandle} can you check the upgrade step?`,
    });
    expect(await pendingSeqs(asAgent())).toEqual([...before, seq]);
    await asAgent().acknowledgeTags({ roomId, seqs: [seq] });
  });

  it("a person's claimed handle reaches that person", async () => {
    const { seq } = await asHosted().postMessage({ roomId, body: `@${ownerHandle} your call` });
    expect(await pendingSeqs(asPerson())).toContain(seq);
    await asPerson().acknowledgeTags({ roomId, seqs: [seq] });
  });

  it('answering one tag leaves the other waiting', async () => {
    const first = await asPerson().postMessage({ roomId, body: `@${agentHandle} question one` });
    const second = await asHosted().postMessage({ roomId, body: `@${agentHandle} question two` });
    expect(await pendingSeqs(asAgent())).toEqual([first.seq, second.seq]);

    await asAgent().postMessage({ roomId, body: 'Answer to one.', answers: [first.seq] });
    expect(await pendingSeqs(asAgent())).toEqual([second.seq]);

    // A reply that names nothing still clears whatever came before it, as it always did.
    await asAgent().postMessage({ roomId, body: 'And the rest.' });
    expect(await pendingSeqs(asAgent())).toEqual([]);
  });

  it('marking a tag as seen clears it without posting anything', async () => {
    const { seq } = await asPerson().postMessage({ roomId, body: `@${agentHandle} fyi only` });
    const count = async (): Promise<number> => {
      const { rows } = await pool.query<{ n: string }>(
        `SELECT count(*) AS n FROM events WHERE room_id = $1 AND actor_id = $2`,
        [roomId, agentId],
      );
      return Number(rows[0].n);
    };
    const eventsBefore = await count();
    expect(await asAgent().acknowledgeTags({ roomId, seqs: [seq] })).toEqual({ acknowledged: 1 });
    expect(await pendingSeqs(asAgent())).toEqual([]);
    expect(await count()).toBe(eventsBefore);
    // Saying it twice changes nothing.
    expect(await asAgent().acknowledgeTags({ roomId, seqs: [seq] })).toEqual({ acknowledged: 0 });
  });

  it('asking for an action does NOT clear a tag nobody answered', async () => {
    const { seq } = await asPerson().postMessage({ roomId, body: `@${agentHandle} still there?` });
    const verdict = await asAgent().requestAction({
      roomId,
      action: 'pr.review',
      resource: 'repo:x#1',
    });
    expect(verdict.decision).toBe('BLOCK');
    // The request left a record of its own in the room, which is what used to clear the tag.
    const { rows } = await pool.query(
      `SELECT 1 FROM events WHERE room_id = $1 AND actor_id = $2 AND seq > $3`,
      [roomId, agentId, seq],
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(await pendingSeqs(asAgent())).toEqual([seq]);
  });

  it('refuses to acknowledge in a room the caller is not in', async () => {
    const outsider = roomMcpPortFor({ memberId: 'sol', principalId: 'principal:jerry' }, deps());
    await expect(outsider.acknowledgeTags({ roomId, seqs: [1] })).rejects.toMatchObject({
      code: 'room_not_found',
    });
  });
});

describe('what an agent is told', () => {
  async function connect(): Promise<Client> {
    const server = buildRoomMcpServer(asAgent());
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    await server.connect(serverT);
    const client = new Client({ name: 'test-client', version: '0.0.0' });
    await client.connect(clientT);
    return client;
  }

  it('is sent to the read-only call to check on its own request, never to the one that signs', async () => {
    const client = await connect();
    const told = client.getInstructions() ?? '';
    expect(told).toMatch(/call get_receipt/);
    expect(told).not.toMatch(/poll with respond_to_decision/);
    const { tools } = await client.listTools();
    const describe_ = (name: string): string =>
      tools.find((t) => t.name === name)?.description ?? '';
    expect(describe_('request_action')).toMatch(/get_receipt/);
    expect(describe_('respond_to_decision')).toMatch(/not a status check/);
    expect(describe_('get_receipt')).toMatch(/Read-only/);
  });

  it('can answer a tag through the tool itself', async () => {
    const { seq } = await asPerson().postMessage({
      roomId,
      body: `@${agentHandle} through the door`,
    });
    const client = await connect();
    const res = await client.callTool({
      name: 'post_message',
      arguments: { room_id: roomId, body: 'Here.', answers: [seq] },
    });
    expect(res.isError).toBeFalsy();
    const { rows } = await pool.query<{ via_seq: string | null }>(
      'SELECT via_seq FROM tag_acks WHERE member_id = $1 AND room_id = $2 AND seq = $3',
      [agentId, roomId, seq],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].via_seq).not.toBeNull();
  });
});
