'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';

// Where to go once signed in. Only this app's own room and create pages — a `next` that could name
// anywhere would make the sign-in screen a way to bounce someone to another site.
const SAFE_NEXT =
  /^\/(home(\/activity|\/agents(\/[A-Za-z0-9_-]{1,80})?)?|start|r\/[A-Za-z0-9-]{1,80}(\/loops)?)$/;

function destination(): string {
  const next = new URLSearchParams(window.location.search).get('next') ?? '';
  return SAFE_NEXT.test(next) ? next : '/home';
}

export function SignInForm() {
  const [credential, setCredential] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/signin', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ credential }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? 'That credential did not work. Check it, or issue a new one.');
        setBusy(false);
        return;
      }
      window.location.href = destination();
    } catch {
      setError('Could not reach Playroom. Check your connection and try again.');
      setBusy(false);
    }
  }

  return (
    <form
      className="join"
      onSubmit={submit}
      aria-describedby={error === null ? undefined : 'signin-error'}
    >
      <h1 className="join-title">Sign in</h1>
      <p className="join-lede">
        For people with their own Playroom credential. Paste it once and this browser stays signed
        in as you.
      </p>

      <label className="join-label" htmlFor="signin-credential">
        Your credential
      </label>
      <p className="join-hint">Kept in a cookie this page cannot read. Never shown again.</p>
      <input
        id="signin-credential"
        className="join-input"
        type="password"
        value={credential}
        onChange={(e) => setCredential(e.target.value)}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        autoComplete="off"
        maxLength={512}
        required
      />

      <button className="join-submit" type="submit" disabled={busy}>
        {busy ? 'Signing you in…' : 'Sign in'}
      </button>

      {error !== null && (
        <p id="signin-error" className="join-error" role="alert">
          {error}
        </p>
      )}

      <p className="entry-alternative">
        Were you sent a short code instead? <Link href="/join">Join with it</Link>.
      </p>
    </form>
  );
}
