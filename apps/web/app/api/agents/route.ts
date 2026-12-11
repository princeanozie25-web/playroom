import { NextResponse } from 'next/server';
import { viewerCredential } from '../../session';

// CREATE AN AGENT OF YOUR OWN, with the viewer's credential added server-side.
//
// The api decides everything (who may, what name, how many) and returns the new agent's connection
// secret exactly once. That secret passes through this handler to the person's own screen and is
// not stored or logged here; the response is marked never to be cached.

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export async function POST(request: Request): Promise<NextResponse> {
  const credential = await viewerCredential();
  if (!credential) {
    return NextResponse.json(
      { type: 'error', code: 'credential_required', message: 'Sign in to create an agent.' },
      { status: 401 },
    );
  }
  const body: unknown = await request.json().catch(() => ({}));
  const name =
    typeof body === 'object' && body !== null ? (body as { name?: unknown }).name : undefined;
  const res = await fetch(`${API_URL}/agents`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${credential.token}`,
    },
    body: JSON.stringify({ name: typeof name === 'string' ? name : '' }),
    cache: 'no-store',
  });
  const payload: unknown = await res
    .json()
    .catch(() => ({ type: 'error', code: 'api_no_answer', message: 'the api did not answer' }));
  return NextResponse.json(payload, {
    status: res.status,
    headers: { 'cache-control': 'no-store' },
  });
}
