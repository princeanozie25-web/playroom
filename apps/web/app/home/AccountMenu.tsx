'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Face, type FaceMember } from '../Face';
import { HOOK, pr } from '../hooks';

// YOURSELF, AND THE WAY OUT.
//
// Your own face opens a small menu that says who is signed in on this browser and lets you sign
// out. Signing out removes the credential from this browser and nothing else: it is not cancelled,
// so someone who was issued one can paste it again.
//
// A GUEST IS TOLD WHAT IT COSTS. Someone who came in with a room code has no credential of their
// own to paste back, and a code works once. They are told so before they sign out, not after.

export function AccountMenu({
  me,
  handle,
  guest,
  placement,
}: {
  me: FaceMember;
  handle: string | null;
  /** True for someone who joined with a room code and has no standing identity. */
  guest: boolean;
  /** `foot` sits at the bottom of a side column and opens upwards; `top` is the phone's corner. */
  placement: 'top' | 'foot';
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);

  // Closes when you click away from it or press Escape, as any small menu does.
  useEffect(() => {
    if (!open) return;
    const away = (e: globalThis.MouseEvent): void => {
      if (menu.current && !menu.current.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  // Opened and closed from here, so the menu's state is one thing and not two that can disagree.
  function toggle(e: MouseEvent<HTMLElement>): void {
    e.preventDefault();
    setOpen((was) => !was);
  }

  async function signOut(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setProblem(false);
    try {
      const res = await fetch('/api/signout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
        cache: 'no-store',
      });
      if (res.ok) {
        // A full load, so nothing this person could see stays on the screen behind them.
        window.location.assign('/');
        return;
      }
      setProblem(true);
    } catch {
      setProblem(true);
    }
    setBusy(false);
  }

  return (
    <details ref={menu} className={`acct acct--${placement}`} open={open} {...pr(HOOK.accountMenu)}>
      {/* NAMED BY WHAT IT SHOWS. Where the name is on screen it is the label, with two words in
          front of it for someone who cannot see that it is a face; where only the face is, the
          label says the name the letters stand for. */}
      {placement === 'foot' ? (
        <summary className="acct__summary" onClick={toggle}>
          <Face member={me} name={me.display_name} />
          <span className="app-nav__who">
            <strong>
              <span className="sr-only">Your account: </span>
              {me.display_name}
            </strong>
            {handle && <span>@{handle}</span>}
          </span>
        </summary>
      ) : (
        <summary
          className="acct__summary"
          aria-label={`Your account: ${me.display_name}`}
          onClick={toggle}
        >
          <Face member={me} name={me.display_name} />
        </summary>
      )}
      <div className="acct__panel">
        {/* At the foot of a column the name is already on screen beside the face. */}
        {placement === 'top' && (
          <p className="acct__who">
            <strong>{me.display_name}</strong>
            <span>{handle ? `@${handle}` : 'Signed in on this browser'}</span>
          </p>
        )}
        {guest && (
          <p className="acct__fine">
            You joined with a code. If you sign out here, you will need a new code to come back.
          </p>
        )}
        <button type="button" className="acct__out" disabled={busy} onClick={() => void signOut()}>
          {busy ? 'Signing out…' : 'Sign out'}
        </button>
        {problem && (
          <p className="acct__fine acct__fine--problem" role="alert">
            Could not sign out. Check your connection and try again.
          </p>
        )}
      </div>
    </details>
  );
}
