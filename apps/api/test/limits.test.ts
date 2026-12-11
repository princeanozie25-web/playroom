import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import {
  ACTION_RESOURCE_MAX_CHARS,
  DOCUMENT_PURPOSE_MAX_CHARS,
  DOCUMENT_TITLE_MAX_CHARS,
  MESSAGE_MAX_CHARS,
} from '@playroom/shared';
import { roomCeilingUsd, spendToday } from '../src/spend.js';
import {
  admitToRoom,
  Client,
  factoryFor,
  httpCreateRoom,
  mintTicket,
  scriptedAdapter,
  startTestServer,
  testPool,
  uniqueRoomId,
  type TestServer,
} from './support.js';

/**
 * ═══ EVERYTHING A MEMBER CAN PUT IN A ROOM HAS A SIZE, AND SO DOES WHAT A ROOM CAN SPEND ═══
 *
 * The HTTP message door capped a message at 8000 characters. The socket — the door every browser
 * uses — capped nothing: a 600,000-character message was stored and handed whole to the next agent
 * tagged. A document's body was capped while its title and purpose, which every agent is shown on
 * every turn, were not. The socket's action frame had none of the bounds the HTTP action door has.
 * And one daily spend ceiling covered every room at once, so one room could use all of it.
 *
 * Asserted from the outside, over a real socket, against a real database: each over-size thing is
 * refused with a named code AND leaves nothing behind.
 */

const pool = testPool();
const rooms: string[] = [];
let server: TestServer;

beforeAll(async () => {
  server = await startTestServer({
    adapterFactory: factoryFor(
      scriptedAdapter('claude-main', [
        { kind: 'text_delta', text: 'a reply' },
        { kind: 'done', tokens_in: 10, tokens_out: 2, stop_reason: 'end_turn' },
      ]),
    ),
  });
});

afterAll(async () => {
  await server.close();
  for (const id of rooms) {
    await pool.query('DELETE FROM events WHERE room_id = $1', [id]);
    await pool.query('DELETE FROM room_members WHERE room_id = $1', [id]);
    await pool.query('DELETE FROM rooms WHERE id = $1', [id]);
  }
  await pool.end();
});

async function newRoom(prefix: string): Promise<string> {
  const roomId = uniqueRoomId(prefix);
  rooms.push(roomId);
  expect((await httpCreateRoom(server.httpBase, roomId, server.token)).status).toBe(201);
  return roomId;
}

async function eventCount(roomId: string, type?: string): Promise<number> {
  const { rows } = await pool.query<{ n: string }>(
    `SELECT count(*) AS n FROM events WHERE room_id = $1 AND ($2::text IS NULL OR event_type = $2)`,
    [roomId, type ?? null],
  );
  return Number(rows[0].n);
}

interface Frame {
  type?: string;
  code?: string;
  event_type?: string;
}

/** A raw socket, so a test can send a frame the product's own client would never build. */
async function rawSocket(roomId: string): Promise<{
  ws: WebSocket;
  frames: Frame[];
  closed: Promise<number>;
  until: (pred: (f: Frame) => boolean, ms?: number) => Promise<Frame>;
}> {
  const ticket = await mintTicket(server.httpBase, server.token, roomId);
  const ws = new WebSocket(`${server.wsBase}/rooms/${roomId}/ws?after=0&ticket=${ticket}`);
  const frames: Frame[] = [];
  ws.on('message', (raw: Buffer) => frames.push(JSON.parse(raw.toString()) as Frame));
  const closed = new Promise<number>((resolve) => ws.on('close', (code) => resolve(code)));
  ws.on('error', () => undefined);
  const until = async (pred: (f: Frame) => boolean, ms = 5000): Promise<Frame> => {
    const end = Date.now() + ms;
    for (;;) {
      const hit = frames.find(pred);
      if (hit) return hit;
      if (Date.now() > end) throw new Error(`no matching frame; saw ${JSON.stringify(frames)}`);
      await new Promise((r) => setTimeout(r, 20));
    }
  };
  await until((f) => f.type === 'hello');
  return { ws, frames, closed, until };
}

describe('a message has a size at the socket too', () => {
  it('refuses a message over the cap, says so, and stores nothing', async () => {
    const roomId = await newRoom('limit-msg');
    const { ws, until } = await rawSocket(roomId);
    try {
      ws.send(
        JSON.stringify({
          type: 'send',
          client_msg_id: 'too-big',
          body: 'x'.repeat(MESSAGE_MAX_CHARS + 1),
        }),
      );
      const refusal = await until((f) => f.type === 'error');
      expect(refusal.code).toBe('message_too_large');
      expect(await eventCount(roomId)).toBe(0);

      // Exactly at the cap is an ordinary message.
      ws.send(
        JSON.stringify({
          type: 'send',
          client_msg_id: 'fits',
          body: 'y'.repeat(MESSAGE_MAX_CHARS),
        }),
      );
      await until((f) => f.event_type === 'message');
      expect(await eventCount(roomId, 'message')).toBe(1);
    } finally {
      ws.close();
    }
  });

  it('refuses an empty message the same way', async () => {
    const roomId = await newRoom('limit-empty');
    const { ws, until } = await rawSocket(roomId);
    try {
      ws.send(JSON.stringify({ type: 'send', client_msg_id: 'empty', body: '' }));
      expect((await until((f) => f.type === 'error')).code).toBe('message_too_large');
      expect(await eventCount(roomId)).toBe(0);
    } finally {
      ws.close();
    }
  });

  it('closes a socket that sends a frame far beyond anything a member may send', async () => {
    const roomId = await newRoom('limit-frame');
    const { ws, closed } = await rawSocket(roomId);
    ws.send(JSON.stringify({ type: 'send', client_msg_id: 'huge', body: 'z'.repeat(600_000) }));
    // The server drops the connection without reading the frame. 1009 is "message too big"; a
    // client can also see 1006 when the connection is cut before the close handshake completes.
    expect([1006, 1009]).toContain(await closed);
    expect(await eventCount(roomId)).toBe(0);
  });
});

describe('an action asked for over the socket has the bounds the HTTP door has', () => {
  it('refuses a request whose subject line is over the cap, and records no decision', async () => {
    const roomId = await newRoom('limit-action');
    const { ws, until } = await rawSocket(roomId);
    try {
      ws.send(
        JSON.stringify({
          type: 'request_action',
          client_msg_id: 'long-resource',
          subject: 'prince',
          action: 'pr.merge',
          resource: 'r'.repeat(ACTION_RESOURCE_MAX_CHARS + 1),
        }),
      );
      expect((await until((f) => f.type === 'error')).code).toBe('action_malformed');
      expect(await eventCount(roomId, 'decision')).toBe(0);
    } finally {
      ws.close();
    }
  });
});

describe("a document's labels have a size, not only its body", () => {
  const upload = (over: Record<string, string>) => ({
    type: 'document_upload',
    client_msg_id: `doc-${Math.random()}`,
    title: 'Notes',
    purpose: 'Background for the review.',
    provenance: 'notes.md',
    declared_type: 'text/markdown',
    content: 'Some plain content.',
    ...over,
  });

  it('refuses an over-long purpose and an over-long title, and keeps neither', async () => {
    const roomId = await newRoom('limit-doc');
    const { ws, frames, until } = await rawSocket(roomId);
    try {
      ws.send(JSON.stringify(upload({ purpose: 'p'.repeat(DOCUMENT_PURPOSE_MAX_CHARS + 1) })));
      expect((await until((f) => f.type === 'error')).code).toBe('document_malformed');

      frames.length = 0;
      ws.send(JSON.stringify(upload({ title: 't'.repeat(DOCUMENT_TITLE_MAX_CHARS + 1) })));
      expect((await until((f) => f.type === 'error')).code).toBe('document_malformed');
      expect(await eventCount(roomId, 'document.added')).toBe(0);

      // The same document with labels inside their caps is accepted.
      frames.length = 0;
      ws.send(JSON.stringify(upload({})));
      await until((f) => f.event_type === 'document.added');
      expect(await eventCount(roomId, 'document.added')).toBe(1);
    } finally {
      ws.close();
    }
  });
});

describe('a room has its own daily spend limit', () => {
  const originalAll = process.env.PLAYROOM_DAILY_USD_CEILING;
  const originalRoom = process.env.PLAYROOM_ROOM_DAILY_USD_CEILING;

  afterEach(() => {
    if (originalAll === undefined) delete process.env.PLAYROOM_DAILY_USD_CEILING;
    else process.env.PLAYROOM_DAILY_USD_CEILING = originalAll;
    if (originalRoom === undefined) delete process.env.PLAYROOM_ROOM_DAILY_USD_CEILING;
    else process.env.PLAYROOM_ROOM_DAILY_USD_CEILING = originalRoom;
  });

  it('is absent when unset, and throws on a value that is not a number', () => {
    delete process.env.PLAYROOM_ROOM_DAILY_USD_CEILING;
    expect(roomCeilingUsd()).toBeNull();
    process.env.PLAYROOM_ROOM_DAILY_USD_CEILING = 'lots';
    expect(() => roomCeilingUsd()).toThrow(/PLAYROOM_ROOM_DAILY_USD_CEILING/);
  });

  it('stops the room that reached it, says so in that room, and leaves other rooms alone', async () => {
    // Plenty of overall allowance, so anything refused below is refused by the ROOM's limit.
    process.env.PLAYROOM_DAILY_USD_CEILING = '1000000';
    delete process.env.PLAYROOM_ROOM_DAILY_USD_CEILING;

    const busy = await newRoom('limit-spend-busy');
    const quiet = await newRoom('limit-spend-quiet');
    await admitToRoom(busy, 'claude-main');
    await admitToRoom(quiet, 'claude-main');

    // One real turn in the busy room, so its spend today is a real, non-zero amount.
    const first = new Client(`${server.wsBase}/rooms/${busy}/ws`, server.token);
    await first.open();
    first.send('@claude first', 'spend-first');
    await first.waitForType('agent.turn.completed', 20000);
    first.close();

    // A room limit lower than what the busy room has already spent.
    process.env.PLAYROOM_ROOM_DAILY_USD_CEILING = '0.000000001';
    const busyState = await spendToday(pool, busy);
    expect(busyState).toMatchObject({ exceeded: true, scope: 'room' });
    expect((await spendToday(pool, quiet)).exceeded).toBe(false);
    // Without a room, only the overall ceiling is consulted.
    expect((await spendToday(pool)).exceeded).toBe(false);

    // A tag in the busy room runs no turn and the room is told why…
    const turnsBefore = await eventCount(busy, 'agent.turn.started');
    const again = new Client(`${server.wsBase}/rooms/${busy}/ws`, server.token);
    await again.open();
    again.send('@claude second', 'spend-second');
    const deadline = Date.now() + 10_000;
    while (!again.bodies().some((b) => b.includes('spending limit for this room'))) {
      if (Date.now() > deadline) throw new Error('the room was never told about its limit');
      await new Promise((r) => setTimeout(r, 25));
    }
    again.close();
    expect(await eventCount(busy, 'agent.turn.started')).toBe(turnsBefore);

    // …while the quiet room still gets a reply.
    const other = new Client(`${server.wsBase}/rooms/${quiet}/ws`, server.token);
    await other.open();
    other.send('@claude hello', 'spend-quiet');
    await other.waitForType('agent.turn.completed', 20000);
    other.close();
  }, 60_000);
});
