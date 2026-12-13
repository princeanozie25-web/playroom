import { describe, expect, it } from 'vitest';
import { POST } from './route';

// ═══ SIGNING OUT ═══
//
// The route ends the one cookie the credential lives in. Asserted here: the cookie is emptied and
// expired with the same flags it was set with, and a request another site could send is refused.

function post(contentType = 'application/json'): Request {
  return new Request('http://localhost/api/signout', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body: '{}',
  });
}

describe('POST /api/signout', () => {
  it('empties the session cookie and expires it at once', async () => {
    const res = await POST(post());
    expect(res.status).toBe(200);
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/^playroom_member=;/);
    expect(cookie).toContain('Max-Age=0');
    expect(cookie.toLowerCase()).toContain('httponly');
    expect(cookie.toLowerCase()).toContain('samesite=lax');
    expect(cookie).toContain('Path=/');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses a request that is not JSON, which is what a form on another site would send', async () => {
    const res = await POST(post('application/x-www-form-urlencoded'));
    expect(res.status).toBe(415);
    expect(res.headers.get('set-cookie')).toBeNull();
  });
});
