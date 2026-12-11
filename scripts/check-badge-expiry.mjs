#!/usr/bin/env node
// scripts/check-badge-expiry.mjs — say which badges are about to expire, before they do.
//
//   node scripts/check-badge-expiry.mjs                 # fail if any badge expires within 14 days
//   node scripts/check-badge-expiry.mjs --within 30     # a wider warning window
//   node scripts/check-badge-expiry.mjs --now 2027-06-20T00:00:00Z   # ask "what would this say on…"
//
// WHY THIS EXISTS. On 30 November 2026 every badge in this directory expired on the same day.
// The evaluator did exactly what it should — BLOCK / BADGE_EXPIRED on every checked action — and
// nothing told anyone it was coming. Failing closed is the right behaviour for the fabric and the
// wrong way to find out. This script is the warning; .github/workflows/badge-expiry.yml runs it
// every morning, and a red run is the alert.
//
// Plain Node on purpose: no dependencies and no build, so the alert cannot be broken by the
// things it is not about. It reads dates only. Whether a signature is valid is a different
// question with its own tool (`pnpm tsx scripts/sign-badges.ts --check`).
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DAY_MS = 24 * 60 * 60 * 1000;
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i === -1 ? fallback : args[i + 1];
};

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(process.env.PLAYROOM_BADGES_DIR ?? resolve(root, 'badges'));
const within = Number(flag('--within', '14'));
const now = new Date(flag('--now', new Date().toISOString()));
if (!Number.isFinite(within) || within < 0) throw new Error('--within must be a number of days');
if (Number.isNaN(now.getTime())) throw new Error('--now must be an ISO date');

const rows = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((file) => {
    const doc = JSON.parse(readFileSync(resolve(dir, file), 'utf8'));
    const expires = new Date(doc.expires);
    // A badge with no readable date is treated as already expired: the evaluator refuses it too.
    const days = Number.isNaN(expires.getTime())
      ? -Infinity
      : Math.floor((expires.getTime() - now.getTime()) / DAY_MS);
    const state = days < 0 ? 'EXPIRED' : days <= within ? 'EXPIRING' : 'ok';
    return {
      file,
      member: String(doc.member ?? '?'),
      expires: String(doc.expires ?? '?'),
      days,
      state,
    };
  });

if (rows.length === 0) throw new Error(`no badges found in ${dir}`);

for (const r of rows) {
  const left =
    r.days === -Infinity ? 'no readable date' : r.days < 0 ? `${-r.days}d ago` : `${r.days}d left`;
  console.log(`${r.state.padEnd(8)} ${r.member.padEnd(14)} ${r.expires}  (${left})`);
}

const due = rows.filter((r) => r.state !== 'ok');
if (due.length > 0) {
  console.error(
    `\n${due.length} of ${rows.length} badge(s) have expired or expire within ${within} days. ` +
      `Until they are re-signed with a later date, every checked action by those members is refused.\n` +
      `Edit "expires" in badges/<member>.json, then: PLAYROOM_BADGE_SIGNING_KEY=… pnpm tsx scripts/sign-badges.ts`,
  );
  process.exit(1);
}
console.log(`\nAll ${rows.length} badges are good for more than ${within} days.`);
