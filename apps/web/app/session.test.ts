import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ═══ THE WEBSITE DOES NOT LEND ITS OWN CREDENTIAL TO WHOEVER ARRIVES ═══
//
// `PLAYROOM_WEB_TOKEN` is the owner's credential. A built app used to attach it to every request
// that carried no session, which on a public URL made every visitor the owner. These tests pin the
// rule that replaced it: a built app has a session or it has nothing; the variable is a
// local-development convenience and nothing else.

const jar = new Map<string, string>();
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
  }),
}));

import { SESSION_COOKIE, viewerCredential } from './session';

describe('viewerCredential', () => {
  beforeEach(() => {
    jar.clear();
    vi.stubEnv('PLAYROOM_WEB_TOKEN', 'OWNER-token');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('a built app with no session has NO credential, even with the variable set', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(await viewerCredential()).toBeUndefined();
  });

  it('a built app uses the session it was given', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    jar.set(SESSION_COOKIE, 'SESSION-token');
    expect(await viewerCredential()).toEqual({ token: 'SESSION-token', source: 'session' });
  });

  it('local development still falls back to the variable', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(await viewerCredential()).toEqual({ token: 'OWNER-token', source: 'deployment' });
  });

  it('a session wins over the fallback in development too', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    jar.set(SESSION_COOKIE, 'SESSION-token');
    expect(await viewerCredential()).toEqual({ token: 'SESSION-token', source: 'session' });
  });
});
