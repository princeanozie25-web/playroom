import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testPool, uniqueRoomId } from './support.js';
import {
  createRoom,
  appendDecision,
  decisionEventById,
  type DecisionPayload,
} from '../src/events.js';
import { chainCommitmentEvents, verifyAuditChain } from '../src/audit.js';
import { readStoredPayload } from '../src/legacy-events.js';

// ═══ EVENTS WRITTEN BEFORE ADR-023 STILL READ, AND ARE NEVER REWRITTEN ═══
//
// ADR-023 renamed the authority document to "badge". Two things have to stay true for rows that were
// already in the log: the room can still read them (in today's words), and the audit chain still
// verifies them (against the bytes that were stored). This file has to spell the earlier names to
// prove either, which is why tests/evidence.test.ts exempts it by name.

const pool = testPool();
const rooms: string[] = [];

beforeEach(async () => {
  await pool.query('DELETE FROM audit_chain');
});

afterEach(async () => {
  await pool.query('DELETE FROM audit_chain');
  for (const r of rooms) {
    await pool.query('DELETE FROM events WHERE room_id = $1', [r]);
    await pool.query('DELETE FROM room_members WHERE room_id = $1', [r]);
    await pool.query('DELETE FROM rooms WHERE id = $1', [r]);
  }
  rooms.length = 0;
});

afterAll(async () => {
  await pool.end();
});

describe('readStoredPayload — the earlier names, read in today’s words', () => {
  it('renames the two hash fields wherever they sit, and leaves the values alone', () => {
    expect(
      readStoredPayload({
        mandate_hash: 'sha256:a',
        nested: { effective_mandate_hash: 'sha256:b', list: [{ mandate_hash: null }] },
      }),
    ).toEqual({
      badge_hash: 'sha256:a',
      nested: { effective_badge_hash: 'sha256:b', list: [{ badge_hash: null }] },
    });
  });

  it('maps the two earlier reason codes, and only where they are a reason code', () => {
    expect(readStoredPayload({ reason_code: 'MANDATE_EXPIRED' })).toEqual({
      reason_code: 'BADGE_EXPIRED',
    });
    expect(readStoredPayload({ reason_code: 'NO_MANDATE' })).toEqual({ reason_code: 'NO_BADGE' });
    // The same letters in a message body are someone's words, not a code. They are history.
    expect(readStoredPayload({ body: 'NO_MANDATE' })).toEqual({ body: 'NO_MANDATE' });
  });

  it('returns a payload written after the rename unchanged, and never mutates its input', () => {
    const today = { badge_hash: 'sha256:a', reason_code: 'PROTECTED_ACTION', n: 1, ok: true };
    expect(readStoredPayload(today)).toEqual(today);
    const earlier = { effective_mandate_hash: 'sha256:b' };
    readStoredPayload(earlier);
    expect(earlier).toEqual({ effective_mandate_hash: 'sha256:b' });
  });
});

describe('a decision stored before ADR-023', () => {
  /** A real decision row, then rewritten in place to the shape it would have had before the rename. */
  async function earlierDecision(): Promise<{ roomId: string; decisionId: string; seq: number }> {
    const roomId = uniqueRoomId('legacy');
    rooms.push(roomId);
    await createRoom(pool, roomId, roomId, 'prince');
    const decision: DecisionPayload = {
      decision_id: `dec_${roomId}`,
      subject: 'claude-main',
      requested_by: 'prince',
      subject_basis: 'self',
      principal: 'principal:prince',
      action: 'pr.merge',
      resource: 'repo:playroom/playroom#pr-1',
      arguments_hash: 'sha256:args',
      decision: 'BLOCK',
      reason_code: 'BADGE_EXPIRED',
      required_signer: null,
      effective_badge_hash: 'sha256:the-document-in-force',
      policy_version: 'playroom-policy/1.0',
    };
    const d = await appendDecision(pool, roomId, 'prince', decision);
    await pool.query(
      `UPDATE events
          SET payload = (payload - 'effective_badge_hash')
                        || jsonb_build_object(
                             'effective_mandate_hash', payload -> 'effective_badge_hash',
                             'reason_code', 'MANDATE_EXPIRED')
        WHERE seq = $1`,
      [d.seq],
    );
    return { roomId, decisionId: decision.decision_id, seq: d.seq };
  }

  it('is read by the room in today’s words', async () => {
    const { roomId, decisionId } = await earlierDecision();
    const ev = await decisionEventById(pool, roomId, decisionId);
    expect(ev?.event_type).toBe('decision');
    const payload = ev?.payload as Record<string, unknown>;
    expect(payload.effective_badge_hash).toBe('sha256:the-document-in-force');
    expect(payload.reason_code).toBe('BADGE_EXPIRED');
    expect(Object.keys(payload)).not.toContain('effective_mandate_hash');
  });

  it('is still stored exactly as it was written, and the audit chain still verifies it', async () => {
    const { seq } = await earlierDecision();
    const anchored = await chainCommitmentEvents(pool);
    expect(anchored.appended).toBeGreaterThanOrEqual(1);
    expect((await verifyAuditChain(pool)).ok).toBe(true);

    const { rows } = await pool.query<{ payload: Record<string, unknown> }>(
      'SELECT payload FROM events WHERE seq = $1',
      [seq],
    );
    expect(rows[0].payload.effective_mandate_hash).toBe('sha256:the-document-in-force');
    expect(rows[0].payload.reason_code).toBe('MANDATE_EXPIRED');
  });
});
