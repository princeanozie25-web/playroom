import { NextResponse } from 'next/server';
import { SESSION_COOKIE, cookieOptions } from '../../session';

// SIGN IN WITH YOUR OWN CREDENTIAL, AND PUT IT WHERE A SCRIPT CANNOT READ IT.
//
// The owner's way in, now that the website no longer lends its own credential to whoever arrives
// without one (see `session.ts`). A credential issued by `scripts/issue-credential.ts` is pasted
// once; this checks it against the api and stores it in the same httpOnly cookie a redeemed room
// code uses. From there every request walks the path a guest's does — one way of being signed in,
// not two.
//
// The credential is never echoed back, never logged here, and never placed in a URL.

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

// A credential with no expiry still gets a cookie that ends: a forgotten browser should not stay
// signed in for ever. Thirty days, then paste it again.
const LONGEST_SESSION_MS = 30 * 24 * 60 * 60 * 1000;

const REFUSED = 'That credential did not work. Check it, or issue a new one.';

export async function POST(request: Request): Promise<NextResponse> {
  // JSON ONLY. A cross-site form cannot send this content type without the browser asking first,
  // so another site cannot sign a visitor's browser into an account of its choosing.
  if (!(request.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) {
    return NextResponse.json({ error: 'Send the credential as JSON.' }, { status: 415 });
  }

  let credential = '';
  try {
    const body: unknown = await request.json();
    if (typeof body === 'object' && body !== null) {
      const value = (body as { credential?: unknown }).credential;
      if (typeof value === 'string') credential = value.trim();
    }
  } catch {
    /* falls through to the 400 below */
  }
  if (!credential || credential.length > 512) {
    return NextResponse.json({ error: 'Paste your credential to sign in.' }, { status: 400 });
  }

  const res = await fetch(`${API_URL}/whoami`, {
    headers: { authorization: `Bearer ${credential}` },
    cache: 'no-store',
  });
  const who = (await res.json().catch(() => null)) as {
    display_name?: string;
    kind?: string;
    expires_at?: string | null;
  } | null;
  if (!res.ok || !who) {
    return NextResponse.json({ error: REFUSED }, { status: 401 });
  }
  // A PERSON'S SCREEN IS FOR A PERSON. An agent's credential signs requests at the api; it does not
  // get a browser session that could click a co-sign.
  if (who.kind !== 'human') {
    return NextResponse.json({ error: REFUSED }, { status: 401 });
  }

  const cap = Date.now() + LONGEST_SESSION_MS;
  const expiry = who.expires_at ? Math.min(new Date(who.expires_at).getTime(), cap) : cap;
  const response = NextResponse.json({ display_name: who.display_name });
  response.cookies.set(SESSION_COOKIE, credential, cookieOptions(new Date(expiry).toISOString()));
  return response;
}
