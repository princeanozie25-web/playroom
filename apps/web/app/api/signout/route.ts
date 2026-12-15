import { NextResponse } from 'next/server';
import { SESSION_COOKIE, cookieOptions } from '../../session';

// SIGN OUT: TAKE THE CREDENTIAL OFF THIS BROWSER.
//
// The credential lives in one httpOnly cookie and nowhere else on this side (see `session.ts`), so
// signing out is ending that cookie. Nothing is cancelled at the api: a credential someone was
// issued still works if they paste it again, which is what lets a person sign out of a borrowed
// computer and back in on their own.

export async function POST(request: Request): Promise<NextResponse> {
  // JSON ONLY, as sign-in is. A cross-site form cannot send this content type without the browser
  // asking first, so another site cannot sign a visitor out behind their back.
  if (!(request.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) {
    return NextResponse.json({ error: 'Send the request as JSON.' }, { status: 415 });
  }
  const response = NextResponse.json(
    { signed_out: true },
    { headers: { 'cache-control': 'no-store' } },
  );
  response.cookies.set(SESSION_COOKIE, '', { ...cookieOptions(null), maxAge: 0 });
  return response;
}
