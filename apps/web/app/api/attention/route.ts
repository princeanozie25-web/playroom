import { NextResponse } from 'next/server';
import { loadAttention } from '../../attention';

// WHAT NEEDS YOU, FOR A SCREEN THAT IS ALREADY OPEN.
//
// The signed-in pages read this on the server when they are drawn. The column of rooms beside an
// open conversation cannot be redrawn that way without redrawing the conversation too, so it asks
// here: the same view, for the same credential, which stays in the web tier's process.

export const dynamic = 'force-dynamic';

export async function GET(): Promise<NextResponse> {
  const headers = { 'cache-control': 'no-store' };
  try {
    const view = await loadAttention();
    if (!view) {
      return NextResponse.json(
        { type: 'error', code: 'credential_required', message: 'Sign in first.' },
        { status: 401, headers },
      );
    }
    return NextResponse.json(view, { headers });
  } catch {
    return NextResponse.json(
      { type: 'error', code: 'api_no_answer', message: 'the api did not answer' },
      { status: 502, headers },
    );
  }
}
