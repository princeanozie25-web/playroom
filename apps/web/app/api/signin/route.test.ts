import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

// ═══ SIGNING IN WITH YOUR OWN CREDENTIAL ═══
//
// The route exchanges a pasted credential for the httpOnly session cookie. Asserted here: it asks
// the api who the credential is before believing it, it never echoes the credential, it refuses an
// agent's credential, and the cookie never outlives the credential.

function post(body: unknown, contentType = 'application/json'): Request {
  return new Request('http://localhost/api/signin', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function whoami(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('POST /api/signin', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a live human credential becomes an httpOnly cookie and is not echoed', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(whoami({ display_name: 'Prince', kind: 'human', expires_at: null }));
    const res = await POST(post({ credential: '  SECRET-abc  ' }));
    expect(res.status).toBe(200);

    const init = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    expect(String(fetchSpy.mock.calls[0]?.[0])).toMatch(/\/whoami$/);
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer SECRET-abc');

    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain('playroom_member=SECRET-abc');
    expect(cookie.toLowerCase()).toContain('httponly');
    expect(cookie.toLowerCase()).toContain('samesite=lax');
    // A credential with no expiry still gets a cookie that ends (30 days).
    expect(cookie).toMatch(/Max-Age=25(919|920)\d\d/);
    expect(await res.text()).not.toContain('SECRET-abc');
  });

  it('the cookie does not outlive a credential that expires sooner', async () => {
    const inAnHour = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      whoami({ display_name: 'Prince', kind: 'human', expires_at: inAnHour }),
    );
    const res = await POST(post({ credential: 'SECRET-abc' }));
    const maxAge = Number(/Max-Age=(\d+)/.exec(res.headers.get('set-cookie') ?? '')?.[1]);
    expect(maxAge).toBeGreaterThan(3500);
    expect(maxAge).toBeLessThanOrEqual(3600);
  });

  it('a credential the api refuses sets no cookie', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(whoami({ type: 'error' }, 401));
    const res = await POST(post({ credential: 'wrong' }));
    expect(res.status).toBe(401);
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it("an agent's credential is refused: a browser session is for a person", async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      whoami({ display_name: 'Sol', kind: 'agent', expires_at: null }),
    );
    const res = await POST(post({ credential: 'AGENT-token' }));
    expect(res.status).toBe(401);
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('an empty credential never reaches the api', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const res = await POST(post({ credential: '   ' }));
    expect(res.status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a body that is not JSON-typed is refused before anything is read', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const res = await POST(post('{"credential":"SECRET-abc"}', 'text/plain'));
    expect(res.status).toBe(415);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
