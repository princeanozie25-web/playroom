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
const EARLIER_KEYS: ReadonlyMap<string, string> = new Map([
  ['mandate_hash', 'badge_hash'],
  ['effective_mandate_hash', 'effective_badge_hash'],
]);

/** Evaluator reason codes as they were written before ADR-023 → today's codes. */
const EARLIER_REASON_CODES: ReadonlyMap<string, string> = new Map([
  ['NO_MANDATE', 'NO_BADGE'],
  ['MANDATE_EXPIRED', 'BADGE_EXPIRED'],
]);

/**
 * A stored payload, read in today's vocabulary.
 *
 * Pure, and it never mutates its input: the caller's object is the row the audit chain may hash
 * next, so it must leave here untouched. A payload written after ADR-023 comes back equal to what
 * went in.
 *
 * Three rules keep the translation from becoming a way in, whatever a row happens to hold:
 *
 *  - TODAY'S NAME WINS. A row carries one spelling or the other. If one ever carried both, the
 *    earlier spelling is dropped rather than allowed to overwrite the current field on the way
 *    out — `signDecision` compares that field to the badge in force.
 *  - THE TWO TABLES ARE MAPS, NOT OBJECTS. Looked up on a plain object, a stored key or code named
 *    `constructor` or `toString` finds the object's own machinery and comes back as that instead
 *    of as itself. A Map holds the four entries above and nothing else.
 *  - EVERY KEY IS COPIED AS AN OWN PROPERTY. Plain assignment would let a stored key named
 *    `__proto__` become the copy's prototype, and the schema parse that follows reads inherited
 *    fields as if they were the row's own. `defineProperty` keeps it an ordinary key, exactly as
 *    `JSON.parse` made it, for the strict parse to judge.
 */
export function readStoredPayload(payload: unknown): unknown {
  if (Array.isArray(payload)) return payload.map(readStoredPayload);
  if (payload === null || typeof payload !== 'object') return payload;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(payload)) {
    const name = EARLIER_KEYS.get(key) ?? key;
    if (name !== key && Object.hasOwn(payload, name)) continue;
    Object.defineProperty(out, name, {
      value:
        key === 'reason_code' && typeof value === 'string'
          ? (EARLIER_REASON_CODES.get(value) ?? value)
          : readStoredPayload(value),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return out;
}
