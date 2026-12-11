import { cookies } from 'next/headers';

/**
 * WHERE A TESTER'S CREDENTIAL LIVES — an httpOnly cookie, and nothing else (S-LIVE).
 *
 * ── WHY A COOKIE AND NOT A SESSIONS TABLE ──
 *
 * The BFF has to authenticate to the api on this person's behalf, which means it needs their token
 * on every request. A `sessions` table mapping an opaque id to a credential would have to store the
 * token in PLAINTEXT to do that — `member_credentials` deliberately keeps only a hash, and a second
 * table holding the readable version would undo that on the first bad backup.
 *
 * So the token stays in the one place that can hold a secret without the database holding it: the
 * browser's cookie jar, `httpOnly` so no script can read it, `sameSite=lax` so it does not travel to
 * other origins, `secure` off localhost.
 *
 * ── AND WHY THIS DOES NOT REOPEN S13-N3 ──
 *
 * S13-N3 was two specific faces: the credential in a WebSocket URL, and the page HTML shipping the
 * server's own long-lived credential to every browser. Neither returns. This token is not in a URL,
 * not in the page, and not reachable from JavaScript; it is a per-person, expiring credential that
 * the person's own redemption created. The socket still gets a single-use ticket and nothing else.
 *
 * The honest difference from before: the browser now holds A credential where previously it held
 * none, and every act it authenticates is attributed to that person rather than to me.
 */

const COOKIE = 'playroom_member';

/** Read the viewer's credential, if they have redeemed one. Server-side only. */
export async function sessionToken(): Promise<string | undefined> {
  const jar = await cookies();
  return jar.get(COOKIE)?.value;
}

/**
 * The credential the BFF should authenticate with, and WHO it belongs to.
 *
 * A SESSION, OR NOTHING — on anything that was built to be served. `PLAYROOM_WEB_TOKEN` is the
 * owner's own credential; it acts as `prince`. It used to be the fallback for every request without
 * a session, on the reasoning that the only browser without one was mine. On a public URL that is
 * not who arrives: every visitor who had not redeemed a code read rooms, posted and approved AS THE
 * OWNER, because the website attached the owner's credential for them.
 *
 * So the fallback now exists only under `next dev` and the test runner, where the one browser
 * really is the developer's and the bootstrap script has written the variable for exactly that.
 * A built app (`next build` sets NODE_ENV to `production`) ignores the variable entirely, whether
 * or not it is set — the owner signs in at `/signin` like anyone else, and gets a cookie.
 *
 * A redeemed or signed-in session still wins over the fallback, always: attribution is the product.
 */
export async function viewerCredential(): Promise<
  { token: string; source: 'session' | 'deployment' } | undefined
> {
  const session = await sessionToken();
  if (session) return { token: session, source: 'session' };
  if (process.env.NODE_ENV === 'production') return undefined;
  const deployment = process.env.PLAYROOM_WEB_TOKEN;
  return deployment ? { token: deployment, source: 'deployment' } : undefined;
}

/** Cookie options for a credential that expires when the credential does. */
export function cookieOptions(expiresAt: string | null): {
  httpOnly: true;
  sameSite: 'lax';
  secure: boolean;
  path: string;
  maxAge?: number;
} {
  // MAX-AGE FROM THE CREDENTIAL, not a constant. A cookie outliving its credential is a browser
  // that looks signed in and cannot connect — the failure mode is a person staring at a room that
  // will not open, with nothing on screen explaining why.
  const maxAge = expiresAt
    ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
    : undefined;
  return {
    httpOnly: true,
    sameSite: 'lax',
    // `secure` would make the cookie undeliverable over plain http, which is what a phone on the
    // local network gets today with no deployment. Keyed off the runtime rather than hardcoded so
    // it turns itself on the moment this is served over HTTPS.
    secure: process.env.NODE_ENV === 'production' && process.env.PLAYROOM_INSECURE_COOKIES !== '1',
    path: '/',
    ...(maxAge === undefined ? {} : { maxAge }),
  };
}

export const SESSION_COOKIE = COOKIE;
