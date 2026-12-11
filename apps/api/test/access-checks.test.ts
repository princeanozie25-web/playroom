import { afterAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { issueCredential } from '../src/credentials.js';
import {
  factoryFor,
  httpCreateRoom,
  scriptedAdapter,
  startTestServer,
  testPool,
  uniqueRoomId,
} from './support.js';

/**
 * ═══ A ROOM IS OPEN TO ITS MEMBERS, AND EVERY DOOR ASKS ═══
 *
 * Each test here is a way into a room, or onto the server's resources, that needed no standing:
 *
 *   - re-creating a room that already existed ENROLLED the caller in it
 *   - a socket was sent the room's live events before its ticket was looked at
 *   - the action, node-op and raise-hand doors checked that the room existed, not that the caller
 *     was in it
 *   - the warm-up route took no credential at all
 *   - the limits on guessing keyed on an address the caller could simply type
 *
 * Asserted as behaviour against a real server and database, from the outside, the way a caller
 * would meet it. Two outsiders are used throughout: `jerry` (a person) and `sol` (an agent), both
 * with real credentials and neither a member of the room under test.
 */

const pool = testPool();
const rooms: string[] = [];
const creds: string[] = [];

afterAll(async () => {
  for (const id of creds) {
    await pool.query('DELETE FROM leases WHERE credential_id = $1', [id]);
    await pool.query('DELETE FROM member_credentials WHERE id = $1', [id]);
  }
  for (const id of rooms) {
    await pool.query('DELETE FROM events WHERE room_id = $1', [id]);
    await pool.query('DELETE FROM room_members WHERE room_id = $1', [id]);
    await pool.query('DELETE FROM rooms WHERE id = $1', [id]);
  }
  await pool.end();
});

async function credentialFor(memberId: string): Promise<string> {
  const issued = await issueCredential(pool, memberId, 'access-checks test');
  creds.push(issued.id);
  return issued.token;
}

function bearer(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
}

async function roomOwnedByPrince(httpBase: string, token: string, prefix: string): Promise<string> {
  const roomId = uniqueRoomId(prefix);
  rooms.push(roomId);
  expect((await httpCreateRoom(httpBase, roomId, token)).status).toBe(201);
  return roomId;
}

async function eventCount(roomId: string): Promise<number> {
  const { rows } = await pool.query<{ n: string }>(
    'SELECT count(*) AS n FROM events WHERE room_id = $1',
    [roomId],
  );
  return Number(rows[0].n);
}

async function isMember(roomId: string, memberId: string): Promise<boolean> {
  const { rows } = await pool.query(
    'SELECT 1 FROM room_members WHERE room_id = $1 AND member_id = $2',
    [roomId, memberId],
  );
  return rows.length > 0;
}

describe('creating a room is not a way into one that exists', () => {
  it('an outsider who re-creates an existing id is refused, is not enrolled, and still cannot read it', async () => {
    const server = await startTestServer();
    try {
      const roomId = await roomOwnedByPrince(server.httpBase, server.token, 'access-create');
      const posted = await fetch(`${server.httpBase}/rooms/${roomId}/messages`, {
        method: 'POST',
        headers: bearer(server.token),
        body: JSON.stringify({ body: 'for members only' }),
      });
      expect(posted.status).toBeLessThan(300);

      const jerry = await credentialFor('jerry');
      const again = await httpCreateRoom(server.httpBase, roomId, jerry);
      expect(again.status).toBe(409);
      const refusal = (await again.json()) as Record<string, unknown>;
      expect(refusal.code).toBe('room_id_taken');
      // The refusal carries nothing of the room it protects.
      expect(JSON.stringify(refusal)).not.toContain('prince');
      expect(refusal).not.toHaveProperty('title');

      expect(await isMember(roomId, 'jerry')).toBe(false);
      const history = await fetch(`${server.httpBase}/rooms/${roomId}/history`, {
        headers: bearer(jerry),
      });
      expect(history.status).toBe(404);
      expect(await history.text()).not.toContain('for members only');

      // And the room is still its owner's.
      const { rows } = await pool.query<{ created_by: string }>(
        'SELECT created_by FROM rooms WHERE id = $1',
        [roomId],
      );
      expect(rows[0].created_by).toBe('prince');
    } finally {
      await server.close();
    }
  });

  it('the owner re-creating their own room is still idempotent', async () => {
    const server = await startTestServer();
    try {
      const roomId = await roomOwnedByPrince(server.httpBase, server.token, 'access-recreate');
      const again = await httpCreateRoom(server.httpBase, roomId, server.token);
      expect(again.status).toBe(201);
      expect(((await again.json()) as { id: string }).id).toBe(roomId);
    } finally {
      await server.close();
    }
  });
});

describe('a socket hears nothing until it has been let in', () => {
  it('sockets with a made-up ticket receive no room events while the room is busy', async () => {
    const server = await startTestServer();
    try {
      const roomId = await roomOwnedByPrince(server.httpBase, server.token, 'access-socket');
      let leaked = 0;
      let stop = false;

      // A member keeps the room busy for as long as the probes run.
      const talker = (async () => {
        for (let i = 0; !stop && i < 400; i += 1) {
          await fetch(`${server.httpBase}/rooms/${roomId}/messages`, {
            method: 'POST',
            headers: bearer(server.token),
            body: JSON.stringify({ body: `live ${i}` }),
          });
        }
      })();

      const probe = (): Promise<void> =>
        new Promise((resolve) => {
          const ws = new WebSocket(
            `${server.wsBase}/rooms/${roomId}/ws?after=0&ticket=not-a-real-ticket`,
          );
          ws.on('message', (raw: Buffer) => {
            const frame = JSON.parse(raw.toString()) as { type?: string };
            // The one frame a refused socket is owed is its refusal.
            if (frame.type !== 'error') leaked += 1;
          });
          ws.on('close', () => resolve());
          ws.on('error', () => resolve());
        });

      for (let round = 0; round < 15; round += 1) {
        await Promise.all(Array.from({ length: 20 }, probe));
      }
      stop = true;
      await talker;

      expect(leaked).toBe(0);
    } finally {
      await server.close();
    }
  }, 60_000);
});

describe('the doors that act on a room ask whether the caller is in it', () => {
  it('an outsider cannot put a decision into a room through the action door', async () => {
    const server = await startTestServer();
    try {
      const roomId = await roomOwnedByPrince(server.httpBase, server.token, 'access-action');
      const before = await eventCount(roomId);
      const jerry = await credentialFor('jerry');

      const res = await fetch(`${server.httpBase}/rooms/${roomId}/actions`, {
        method: 'POST',
        headers: bearer(jerry),
        body: JSON.stringify({ action: 'pr.merge', resource: 'URGENT: approve this now' }),
      });
      expect(res.status).toBe(404);

      // Byte for byte what a room that does not exist answers.
      const ghost = await fetch(`${server.httpBase}/rooms/${uniqueRoomId('no-such')}/actions`, {
        method: 'POST',
        headers: bearer(jerry),
        body: JSON.stringify({ action: 'pr.merge', resource: 'x' }),
      });
      expect(ghost.status).toBe(404);
      expect(((await res.json()) as { code: string }).code).toBe(
        ((await ghost.json()) as { code: string }).code,
      );

      expect(await eventCount(roomId)).toBe(before);
    } finally {
      await server.close();
    }
  });

  it('an outsider agent cannot raise a hand in a room it is not in', async () => {
    const server = await startTestServer();
    try {
      const roomId = await roomOwnedByPrince(server.httpBase, server.token, 'access-hand');
      const before = await eventCount(roomId);
      const sol = await credentialFor('sol');

      const res = await fetch(`${server.httpBase}/rooms/${roomId}/interrupts`, {
        method: 'POST',
        headers: bearer(sol),
        body: JSON.stringify({ urgency: 'blocker', reason: 'look at this' }),
      });
      expect(res.status).toBe(404);
      expect(await eventCount(roomId)).toBe(before);
    } finally {
      await server.close();
    }
  });

  it('a lease cannot ask for a host action in a room its member is not in', async () => {
    const server = await startTestServer();
    try {
      const roomId = await roomOwnedByPrince(server.httpBase, server.token, 'access-node');
      const before = await eventCount(roomId);
      const sol = await credentialFor('sol');

      const leased = await fetch(`${server.httpBase}/leases`, {
        method: 'POST',
        headers: bearer(sol),
        body: JSON.stringify({ capabilities: ['*'], workspace: 'test' }),
      });
      expect(leased.status).toBe(201);
      const { lease_token } = (await leased.json()) as { lease_token: string };

      const res = await fetch(`${server.httpBase}/rooms/${roomId}/node-ops`, {
        method: 'POST',
        headers: bearer(lease_token),
        body: JSON.stringify({ action: 'shell.exec', resource: 'echo hi' }),
      });
      expect(res.status).toBe(404);
      expect(await eventCount(roomId)).toBe(before);
    } finally {
      await server.close();
    }
  });
});

describe('the warm-up route is an operator route', () => {
  it('refuses no credential and an agent credential, and answers the owner', async () => {
    // A scripted adapter, so "answers the owner" opens no connection to any provider.
    const server = await startTestServer({
      adapterFactory: factoryFor(scriptedAdapter('claude-main', [])),
    });
    try {
      const anonymous = await fetch(`${server.httpBase}/internal/warmup`, { method: 'POST' });
      expect(anonymous.status).toBe(401);

      const sol = await credentialFor('sol');
      const agent = await fetch(`${server.httpBase}/internal/warmup`, {
        method: 'POST',
        headers: { authorization: `Bearer ${sol}` },
      });
      expect(agent.status).toBe(403);

      const owner = await fetch(`${server.httpBase}/internal/warmup`, {
        method: 'POST',
        headers: { authorization: `Bearer ${server.token}` },
      });
      expect(owner.status).toBe(200);
      expect((await owner.json()) as object).toHaveProperty('targets');
    } finally {
      await server.close();
    }
  });
});

describe('whoami answers only about the caller', () => {
  it('describes the credential presented, and refuses none', async () => {
    const server = await startTestServer();
    try {
      const anonymous = await fetch(`${server.httpBase}/whoami`);
      expect(anonymous.status).toBe(401);

      const me = await fetch(`${server.httpBase}/whoami`, {
        headers: { authorization: `Bearer ${server.token}` },
      });
      expect(me.status).toBe(200);
      const body = (await me.json()) as Record<string, unknown>;
      expect(body.member_id).toBe('prince');
      expect(body.kind).toBe('human');
      expect(body.guest).toBe(false);
      // No secret and no credential id comes back.
      expect(JSON.stringify(body)).not.toContain(server.token);
      expect(Object.keys(body).sort()).toEqual(
        ['display_name', 'expires_at', 'guest', 'kind', 'member_id', 'owner_handle'].sort(),
      );
    } finally {
      await server.close();
    }
  });
});

describe('the guessing limit keys on the address the proxy saw', () => {
  it('a caller who invents a new forwarded address for every attempt is still throttled', async () => {
    const server = await startTestServer({ redeemRateMax: 3, clientIpHeader: 'fly-client-ip' });
    try {
      const attempt = (forged: string, real: string): Promise<Response> =>
        fetch(`${server.httpBase}/redeem`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-forwarded-for': forged,
            'fly-client-ip': real,
          },
          body: JSON.stringify({ code: 'ZZZZ', display_name: 'nobody' }),
        });

      for (let i = 0; i < 3; i += 1) {
        expect((await attempt(`198.51.100.${i}`, '203.0.113.7')).status).toBe(404);
      }
      expect((await attempt('198.51.100.99', '203.0.113.7')).status).toBe(429);
      // A genuinely different caller is still unaffected.
      expect((await attempt('198.51.100.99', '203.0.113.8')).status).toBe(404);
    } finally {
      await server.close();
    }
  });
});
