import { NextResponse } from 'next/server';
import { viewerCredential } from '../../session';

// CLAIM A HANDLE, with the viewer's own credential added server-side.
//
// The browser sends the handle it wants; this forwards it to the api as the signed-in person. The
// api decides everything: the shape, whether it is taken, whether this person may claim one at
// all, and that it happens once. Its answer, including its sentence, is passed straight back.

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export async function POST(request: Request): Promise<NextResponse> {
  const credential = await viewerCredential();
  if (!credential) {
    return NextResponse.json(
      { type: 'error', code: 'credential_required', message: 'Sign in to claim a handle.' },
      { status: 401 },
    );
  }
  const body: unknown = await request.json().catch(() => ({}));
  const wanted =
    typeof body === 'object' && body !== null ? (body as { handle?: unknown }).handle : undefined;
  const res = await fetch(`${API_URL}/handle`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${credential.token}`,
    },
    body: JSON.stringify({ handle: typeof wanted === 'string' ? wanted : '' }),
    cache: 'no-store',
  });
  const payload: unknown = await res
    .json()
    .catch(() => ({ type: 'error', code: 'api_no_answer', message: 'the api did not answer' }));
  return NextResponse.json(payload, { status: res.status });
}
