// scripts/sign-badges.ts — sign every badge under badges/ with the Ed25519 private key.
//
//   PLAYROOM_BADGE_SIGNING_KEY=<pkcs8-der-base64> pnpm tsx scripts/sign-badges.ts
//   pnpm tsx scripts/sign-badges.ts --check     # verify committed signatures; write nothing, need no key
//
// THE PRIVATE KEY SIGNS AND LIVES IN THE ENVIRONMENT, NEVER IN THE TREE — a local .env or a CI
// secret (badges/README.md records how it is held and rotated). Each file gains a
// `sig: "ed25519:<b64>"` sibling of its payload, signed over the SAME canonical bytes the hash is
// taken over (packages/fabric/src/badge.ts owns the one serialiser). After signing, every
// freshly-written signature is VERIFIED before the file is written: a signing key that does not
// match the trust root fails LOUDLY here, rather than silently at runtime as a
// BLOCK/SIGNATURE_INVALID on a badge that looks fine on disk.
//
// The verification key is the one `loadBadges` itself uses — the committed TRUSTED_BADGE_PUBKEY
// unless `PLAYROOM_BADGE_PUBKEY` overrides it — so ROTATION works end to end: set the override to
// the NEW public key and sign with the NEW private key, and this guard accepts them exactly as the
// runtime will. Verifying against the hard-coded constant would reject a correct rotation.
//
// Structured as main() rather than top-level await, matching migrate.ts: this directory is
// transformed to CJS, where top-level await does not compile.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  Badge,
  signBadge,
  verifyBadgeSig,
  TRUSTED_BADGE_PUBKEY,
} from '../packages/fabric/src/index.js';

try {
  process.loadEnvFile();
} catch {
  /* no .env — rely on the environment */
}

function main(): void {
  const check = process.argv.includes('--check');
  const key = process.env.PLAYROOM_BADGE_SIGNING_KEY;
  if (!check && !key) {
    throw new Error(
      'PLAYROOM_BADGE_SIGNING_KEY is not set. The private key (Ed25519, PKCS8 DER, base64) signs ' +
        'the badges; it lives in a local .env or a CI secret, never in the tree. Use --check to ' +
        'verify the committed signatures without a key.',
    );
  }

  // The public key to verify against: the same resolution loadBadges uses (override, else committed).
  const pub = process.env.PLAYROOM_BADGE_PUBKEY || TRUSTED_BADGE_PUBKEY;

  const dir = resolve(process.cwd(), 'badges');
  const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
  if (files.length === 0) throw new Error(`no badges found under ${dir}`);

  let ok = 0;
  for (const file of files) {
    const path = resolve(dir, file);
    const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
    // Peel any existing signature off before parsing — the schema is the ten fields, `sig` is a
    // sibling. `.parse` (not `safeParse`) so a malformed badge throws: only valid ones are signed.
    const { sig: _existing, ...payload } = raw;
    const badge = Badge.parse(payload);

    if (check) {
      const current = typeof raw.sig === 'string' ? raw.sig : '';
      const valid = verifyBadgeSig(badge, current, pub);
      console.log(`${valid ? 'OK  ' : 'BAD '} ${file}`);
      if (valid) ok++;
      continue;
    }

    const sig = signBadge(badge, key!);
    if (!verifyBadgeSig(badge, sig, pub)) {
      throw new Error(
        `${file}: the freshly-signed signature does NOT verify against the trust root — the signing ` +
          `key does not match the public key in use (PLAYROOM_BADGE_PUBKEY, else the committed ` +
          `TRUSTED_BADGE_PUBKEY). No files written.`,
      );
    }
    // `sig` last, payload keys in their original order. Whitespace is cosmetic: the signature and
    // hash are over the canonical payload, so `prettier --write` afterwards cannot invalidate them.
    writeFileSync(path, JSON.stringify({ ...payload, sig }, null, 2) + '\n');
    console.log(`signed ${file}`);
    ok++;
  }

  if (check) {
    console.log(`\n${ok}/${files.length} badges verify against the trust root in use.`);
    if (ok !== files.length) {
      throw new Error('some badges do not verify against the trust root — re-sign them.');
    }
  } else {
    console.log(
      `\nsigned ${ok} badge(s); each verified against the trust root in use before writing.`,
    );
  }
}

main();
