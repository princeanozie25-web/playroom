import { NextResponse } from 'next/server';
import { viewerCredential } from '../../../../session';

// "I HAVE SEEN THIS ROOM UP TO HERE." Sent by an open room so the list of rooms can show a dot only
// where something is new. The api checks the viewer is in the room and never moves the mark back.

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
  const body = (await request.json().catch(() => null)) as { seq?: unknown } | null;
  const res = await fetch(`${API_URL}/rooms/${encodeURIComponent(id)}/read`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${credential.token}`,
    },
    body: JSON.stringify({ seq: body?.seq }),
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
