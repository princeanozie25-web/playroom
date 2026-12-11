import { NextResponse } from 'next/server';
import { viewerCredential } from '../../../../session';

// ADD ONE OF YOUR OWN AGENTS TO A ROOM YOU OWN. The api holds both rules (your agent, your room);
// this adds the viewer's credential and passes the answer back.

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const credential = await viewerCredential();
  if (!credential) {
    return NextResponse.json(
      { type: 'error', code: 'credential_required', message: 'Sign in first.' },
      { status: 401 },
    );
  }
  const { id } = await params;
  const body: unknown = await request.json().catch(() => ({}));
  const member =
    typeof body === 'object' && body !== null ? (body as { member?: unknown }).member : undefined;
  const res = await fetch(`${API_URL}/rooms/${encodeURIComponent(id)}/members`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${credential.token}`,
    },
    body: JSON.stringify({ member: typeof member === 'string' ? member : '' }),
    cache: 'no-store',
  });
  const payload: unknown = await res
    .json()
    .catch(() => ({ type: 'error', code: 'api_no_answer', message: 'the api did not answer' }));
  return NextResponse.json(payload, { status: res.status });
}
