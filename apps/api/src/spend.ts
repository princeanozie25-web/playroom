import type { Pool } from 'pg';

/**
 * A DAILY SPEND CEILING THAT REFUSES OUT LOUD (Bible §18, S-LIVE).
 *
 * ── WHY THIS EXISTS TODAY AND NOT AT S2.7 ──
 *
 * Per-room budgets, per-member allowances and a real cost model are S2.7. This is not that. This is
 * the floor underneath them, and it exists because strangers are about to spend MY provider keys: a
 * public URL with real keys and no ceiling has exactly one failure mode, and it arrives as a bill.
 *
 * Blunt on purpose. One number, all rooms, all members, resets at midnight UTC. A per-member ceiling
 * would be fairer and would need a policy about who gets how much, which is a product decision this
 * slice must not quietly make.
 *
 * ── IT IS COUNTED FROM THE LOG, NOT FROM A COUNTER ──
 *
 * `agent.turn.completed` carries `cost_usd` for every turn ever run (S0.3), and `room.summary`
 * carries it for every summariser call (S1.6) — BOTH are real model spend on a real key, so both
 * count here. Summing them is the same reasoning the interrupt budget follows: a separate counter is
 * a second representation of a fact the log already holds, and the two drift the first time a write
 * fails between them. A restart forgets a counter; it cannot forget the log.
 *
 * The cost of that choice is honest: this is a query per summon rather than a variable read. It is
 * one indexed aggregate against rows from today, next to a provider call that takes a second.
 *
 * ── WHAT IT CANNOT DO ──
 *
 * IT CANNOT STOP A TURN ALREADY RUNNING, and it cannot stop the turn that crosses the line — a turn
 * is checked before it starts and its cost is known only when it finishes. So the ceiling is a
 * threshold that gets crossed and then closes, not a hard cap: the real spend can exceed it by up to
 * one turn per concurrent stream. With `max_output_tokens` of 512 on the guest adapters that
 * overshoot is fractions of a cent, and stating it is better than implying a precision this does not
 * have.
 */

/** Read the ceiling. Absent means no ceiling — see `ceilingConfigured` for why that is loud. */
export function ceilingUsd(): number | null {
  const raw = process.env.PLAYROOM_DAILY_USD_CEILING;
  if (raw === undefined || raw.trim() === '') return null;
  const n = Number(raw);
  // A MALFORMED CEILING IS NOT NO CEILING. `PLAYROOM_DAILY_USD_CEILING=five` must not read as
  // unlimited — that is the shape of every fail-open configuration bug, and this is the one setting
  // whose failure is measured in money.
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(
      `PLAYROOM_DAILY_USD_CEILING is not a number: ${JSON.stringify(raw)} — ` +
        'unset it to run without a ceiling, deliberately',
    );
  }
  return n;
}

/**
 * THE SAME KIND OF LIMIT, PER ROOM.
 *
 * One daily ceiling across every room means one busy room, or one room somebody is deliberately
 * running hot, spends the whole day's allowance and silences every other room with it. This is the
 * second number: what any single room may spend in a day. Unset means no per-room limit, for the
 * same reason the overall one is optional; malformed throws, for the same reason too.
 */
export function roomCeilingUsd(): number | null {
  const raw = process.env.PLAYROOM_ROOM_DAILY_USD_CEILING;
  if (raw === undefined || raw.trim() === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new Error(
      `PLAYROOM_ROOM_DAILY_USD_CEILING is not a number: ${JSON.stringify(raw)} — ` +
        'unset it to run without a per-room ceiling, deliberately',
    );
  }
  return n;
}

export interface SpendState {
  /** Today's spend in USD, summed from the log. For a `room` limit, this room's spend today. */
  spent_usd: number;
  /** The ceiling, or null when none is configured. */
  ceiling_usd: number | null;
  /** Null when there is no ceiling — reported as absent rather than as a large number. */
  remaining_usd: number | null;
  exceeded: boolean;
  /**
   * WHICH limit these numbers describe. `all` is the deployment's daily ceiling; `room` is this
   * room's own, and is reported only when it is the one that has been reached.
   */
  scope: 'all' | 'room';
}

const TODAY_SPEND = `SELECT sum(cost_usd) AS spent
       FROM events
      WHERE event_type IN ('agent.turn.completed', 'room.summary')
        AND cost_usd IS NOT NULL
        AND ts >= date_trunc('day', now() AT TIME ZONE 'UTC')`;

/**
 * Today's spend against the ceiling that applies.
 *
 * With a `roomId`, the room's own ceiling is checked as well, and when THAT is the one reached the
 * state describes the room (`scope: 'room'`). The overall ceiling is checked first and wins when
 * both are reached, because it is the one that stops everything.
 */
export async function spendToday(pool: Pool, roomId?: string): Promise<SpendState> {
  const ceiling = ceilingUsd();
  const { rows } = await pool.query<{ spent: string | null }>(TODAY_SPEND);
  const spent = Number(rows[0]?.spent ?? 0);
  const overall: SpendState = {
    spent_usd: spent,
    ceiling_usd: ceiling,
    remaining_usd: ceiling === null ? null : Math.max(0, ceiling - spent),
    exceeded: ceiling !== null && spent >= ceiling,
    scope: 'all',
  };
  if (overall.exceeded || roomId === undefined) return overall;

  const roomCeiling = roomCeilingUsd();
  if (roomCeiling === null) return overall;
  const room = await pool.query<{ spent: string | null }>(`${TODAY_SPEND} AND room_id = $1`, [
    roomId,
  ]);
  const roomSpent = Number(room.rows[0]?.spent ?? 0);
  if (roomSpent < roomCeiling) return overall;
  return {
    spent_usd: roomSpent,
    ceiling_usd: roomCeiling,
    remaining_usd: 0,
    exceeded: true,
    scope: 'room',
  };
}

export async function roomSpend(pool: Pool, roomId: string): Promise<number> {
  const { rows } = await pool.query<{ spent: string | null }>(
    `SELECT sum(cost_usd) AS spent
       FROM events
      WHERE room_id = $1
        AND event_type IN ('agent.turn.completed', 'room.summary')
        AND cost_usd IS NOT NULL`,
    [roomId],
  );
  return Number(rows[0]?.spent ?? 0);
}

/**
 * The sentence the room shows when the ceiling is reached.
 *
 * WRITTEN FOR THE PERSON WHO JUST TAGGED SOMEBODY, not for me. It says what happened, that it is not
 * their fault, and when it stops — because the alternative is a tester tagging an agent, getting
 * silence, and concluding the product is broken. Silence is the one thing a refusal may never be.
 *
 * No dollar amount for the SPEND, deliberately: what a stranger has spent of my money is not a
 * number they need, and a running total in a shared room invites a game. The ceiling itself is named
 * because it explains the shape of the limit.
 */
export function ceilingMessage(state: SpendState): string {
  const ceiling = state.ceiling_usd === null ? 'the daily limit' : `today's $${state.ceiling_usd}`;
  return (
    `${ceiling} spending limit for this room has been reached, so nobody's agent will reply ` +
    'until it resets at midnight UTC. Nothing you did caused this and nothing was lost — ' +
    'messages still send, and the transcript is intact.'
  );
}
