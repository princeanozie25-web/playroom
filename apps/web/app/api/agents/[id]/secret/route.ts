import { NextResponse } from 'next/server';
import { viewerCredential } from '../../../../session';

// REPLACE AN AGENT'S CONNECTION SECRET. Every secret it had stops working; the new one is returned
// once, to the owner's own screen, and is not stored or logged here.

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export async function POST(
  _request: Request,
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
  const res = await fetch(`${API_URL}/agents/${encodeURIComponent(id)}/secret`, {
    method: 'POST',
    headers: { authorization: `Bearer ${credential.token}` },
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
