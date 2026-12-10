// ═══ EVENTS WRITTEN BEFORE ADR-023 ════════════════════════════════════════════════════════════
//
// ADR-023 renamed the document that says what a member may do: it is a BADGE. Events already in the
// log were written with the earlier field names and reason codes, and they stay exactly as stored.
// The audit chain hashes each source payload as it sits in the table (audit.ts), so rewriting old
// rows to match the new words would be indistinguishable from tampering — and would be tampering.
//
// So the earlier names are translated HERE, at the one place a stored row becomes a wire event
// (`rowToServerEvent` in events.ts), and nowhere else. Receipts keep disclosing the payload exactly
// as stored, because that is the thing their hash covers.
//
// This file and its test are the only living source allowed to spell the earlier names;
// tests/evidence.test.ts lists both by name, so the exemption is visible and can be argued with.

/** Field names as they were written before ADR-023 → the names the wire schema uses now. */
const EARLIER_KEYS: Readonly<Record<string, string>> = {
  mandate_hash: 'badge_hash',
  effective_mandate_hash: 'effective_badge_hash',
};

/** Evaluator reason codes as they were written before ADR-023 → today's codes. */
const EARLIER_REASON_CODES: Readonly<Record<string, string>> = {
  NO_MANDATE: 'NO_BADGE',
  MANDATE_EXPIRED: 'BADGE_EXPIRED',
};

/**
 * A stored payload, read in today's vocabulary.
 *
 * Pure, and it never mutates its input: the caller's object is the row the audit chain may hash
 * next, so it must leave here untouched. A payload written after ADR-023 comes back equal to what
 * went in.
 */
export function readStoredPayload(payload: unknown): unknown {
  if (Array.isArray(payload)) return payload.map(readStoredPayload);
  if (payload === null || typeof payload !== 'object') return payload;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    const name = EARLIER_KEYS[key] ?? key;
    out[name] =
      key === 'reason_code' && typeof value === 'string'
        ? (EARLIER_REASON_CODES[value] ?? value)
        : readStoredPayload(value);
  }
  return out;
}
