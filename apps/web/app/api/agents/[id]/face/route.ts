import { NextResponse } from 'next/server';
import { viewerCredential } from '../../../../session';

// CHOOSE AN AGENT'S FACE. The api decides whether the agent is the caller's and whether the face
// is on the list; this passes the question on with the caller's own credential and hands back the
// answer, sentence included.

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
  const body = (await request.json().catch(() => null)) as { face?: unknown } | null;
  const res = await fetch(`${API_URL}/agents/${encodeURIComponent(id)}/face`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${credential.token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ face: body?.face ?? null }),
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
