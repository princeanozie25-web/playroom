import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { issueCredential } from '../src/credentials.js';
import { admitMember } from '../src/events.js';
import {
  httpCreateRoom,
  mintTicket,
  startTestServer,
  testPool,
  uniqueRoomId,
  type TestServer,
} from './support.js';

/**
 * ═══ WHAT NEEDS YOU, ACROSS EVERY ROOM, FROM THE LOG ═══
 *
 * `GET /attention` is the standing answer to "is anything waiting on me?". These tests hold it to
 * three properties: it lists a co-sign for the person who must sign it and for nobody else; it
 * moves that item from "needs you" to "done" when it is answered, because both are read from the
 * same events; and it never shows a room the caller is not in.
 */

const pool = testPool();
const rooms: string[] = [];
const creds: string[] = [];
let server: TestServer;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await server.close();
  for (const id of creds) await pool.query('DELETE FROM member_credentials WHERE id = $1', [id]);
  for (const id of rooms) {
    await pool.query('DELETE FROM events WHERE room_id = $1', [id]);
    await pool.query('DELETE FROM room_members WHERE room_id = $1', [id]);
    await pool.query('DELETE FROM rooms WHERE id = $1', [id]);
  }
  await pool.end();
});

async function credentialFor(memberId: string): Promise<string> {
  const issued = await issueCredential(pool, memberId, 'attention test');
  creds.push(issued.id);
  return issued.token;
}

interface View {
  member_id: string;
  needs_you: Array<{
    room_id: string;
    decision_id: string;
    action: string;
    subject: string;
    expires_at: string;
    asked_at: string;
    effect: { kind: string; resource?: string };
  }>;
  working: unknown[];
  done: Array<{ room_id: string; decision_id: string; resolution: string; signed_by: string }>;
  rooms: Array<{ id: string; title: string; last_activity: string | null }>;
}

async function attention(token: string): Promise<View> {
  const res = await fetch(`${server.httpBase}/attention`, {
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.status).toBe(200);
  return (await res.json()) as View;
}

/** A room owned by prince with claude-main in it, and one pr.merge co-sign waiting on prince. */
async function roomWithPendingCoSign(): Promise<{ roomId: string; decisionId: string }> {
  const roomId = uniqueRoomId('attention');
  rooms.push(roomId);
  expect((await httpCreateRoom(server.httpBase, roomId, server.token)).status).toBe(201);
  await admitMember(pool, roomId, 'claude-main');
  const claude = await credentialFor('claude-main');
  const asked = await fetch(`${server.httpBase}/rooms/${roomId}/actions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${claude}`, 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'pr.merge', resource: 'repo:example/example#pr-7' }),
  });
  expect(asked.status).toBe(200);
  const body = (await asked.json()) as { decision: string; decision_id: string };
  expect(body.decision).toBe('CO_SIGN');
  return { roomId, decisionId: body.decision_id };
}

async function signOverSocket(
  roomId: string,
  decisionId: string,
  resolution: 'APPROVED' | 'DENIED',
): Promise<void> {
  const ticket = await mintTicket(server.httpBase, server.token, roomId);
  const ws = new WebSocket(`${server.wsBase}/rooms/${roomId}/ws?after=0&ticket=${ticket}`);
  await new Promise<void>((resolve, reject) => {
    ws.on('error', reject);
    ws.on('message', (raw: Buffer) => {
      const frame = JSON.parse(raw.toString()) as { type?: string; event_type?: string };
      if (frame.type === 'hello') {
        ws.send(
          JSON.stringify({
            type: 'sign_decision',
            client_msg_id: `sign-${decisionId}`,
            decision_id: decisionId,
            resolution,
          }),
        );
      }
      if (frame.event_type === 'decision.resolved') resolve();
    });
  });
  ws.close();
}

describe('GET /attention', () => {
  it('needs a credential', async () => {
    expect((await fetch(`${server.httpBase}/attention`)).status).toBe(401);
  });

  it('lists a co-sign for the person who must sign it, with what it is about and when it lapses', async () => {
    const { roomId, decisionId } = await roomWithPendingCoSign();
    const view = await attention(server.token);

    expect(view.member_id).toBe('prince');
    const item = view.needs_you.find((n) => n.decision_id === decisionId);
    expect(item).toBeDefined();
    expect(item).toMatchObject({
      room_id: roomId,
      action: 'pr.merge',
      subject: 'claude-main',
      effect: { kind: 'record', resource: 'repo:example/example#pr-7' },
    });
    expect(new Date(item!.expires_at).getTime()).toBeGreaterThan(
      new Date(item!.asked_at).getTime(),
    );
    expect(view.rooms.some((r) => r.id === roomId && r.last_activity !== null)).toBe(true);
  });

  it('does not list it for the agent that asked: an agent cannot sign', async () => {
    const { roomId } = await roomWithPendingCoSign();
    const claude = await credentialFor('claude-main');
    const view = await attention(claude);
    expect(view.needs_you).toEqual([]);
    // It is still a member, so it sees the room itself.
    expect(view.rooms.some((r) => r.id === roomId)).toBe(true);
  });

  it('shows nothing of a room the caller is not in', async () => {
    const { roomId, decisionId } = await roomWithPendingCoSign();
    const jerry = await credentialFor('jerry');
    const text = JSON.stringify(await attention(jerry));
    expect(text).not.toContain(roomId);
    expect(text).not.toContain(decisionId);
  });

  it('moves an answered co-sign from needs-you to done', async () => {
    const { roomId, decisionId } = await roomWithPendingCoSign();
    expect(
      (await attention(server.token)).needs_you.some((n) => n.decision_id === decisionId),
    ).toBe(true);

    await signOverSocket(roomId, decisionId, 'DENIED');

    const after = await attention(server.token);
    expect(after.needs_you.some((n) => n.decision_id === decisionId)).toBe(false);
    expect(after.done.find((d) => d.decision_id === decisionId)).toMatchObject({
      room_id: roomId,
      resolution: 'DENIED',
      signed_by: 'prince',
    });
  });

  it('drops a co-sign whose time to sign has passed', async () => {
    const { roomId, decisionId } = await roomWithPendingCoSign();
    await pool.query(
      `UPDATE events SET ts = now() - interval '30 days'
        WHERE room_id = $1 AND event_type = 'decision' AND payload ->> 'decision_id' = $2`,
      [roomId, decisionId],
    );
    const view = await attention(server.token);
    expect(view.needs_you.some((n) => n.decision_id === decisionId)).toBe(false);
  });
});
