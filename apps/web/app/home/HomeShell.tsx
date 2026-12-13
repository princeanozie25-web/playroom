import Link from 'next/link';
import type { ReactNode } from 'react';
import { AppBrand } from '../AppBrand';
import type { FaceMember } from '../Face';
import { ThemeToggle } from '../ThemeToggle';
import { headline, type AttentionView } from '../attention';
import { principalAccent } from '../badge';
import { AccountMenu } from './AccountMenu';

// THE FRAME AROUND EVERYTHING YOU SEE AFTER SIGNING IN: three places and yourself.
//
// Rooms is where the conversations are, Activity is what is waiting on you or happening without
// you, Agents is the assistants you have brought. On a phone the three sit in a bar at the bottom,
// where a thumb is; on a wider screen they are a slim column on the left with your own face at its
// foot. A conversation has neither on a phone: there, inside a room there is only the room. On a
// wide screen the room keeps a column of its own beside it (RoomRail).
//
// Activity carries one amber dot while something is waiting on your signature. That is the only
// mark in this frame, and it is never a number. Your own face opens who is signed in and the way out.

export type HomeTab = 'rooms' | 'activity' | 'agents';

const TABS: Array<{ id: HomeTab; label: string; href: string; icon: ReactNode }> = [
  {
    id: 'rooms',
    label: 'Rooms',
    href: '/home',
    icon: (
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z" />
    ),
  },
  {
    id: 'activity',
    label: 'Activity',
    href: '/home/activity',
    icon: <path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" />,
  },
  {
    id: 'agents',
    label: 'Agents',
    href: '/home/agents',
    icon: (
      <>
        <rect x="5" y="8" width="14" height="11" rx="3" />
        <path d="M12 8V4.5M9.5 13.5h.01M14.5 13.5h.01" />
      </>
    ),
  },
];

export function HomeShell({
  view,
  tab,
  children,
}: {
  view: AttentionView;
  tab: HomeTab;
  children: ReactNode;
}) {
  const me: FaceMember = {
    id: view.member_id,
    kind: 'human',
    display_name: view.names[view.member_id] ?? view.member_id,
    colour: view.ordinal == null ? null : principalAccent(view.ordinal),
  };
  const waiting = view.needs_you.length;
  // Someone with no standing identity came in with a room code, which works once.
  const guest = !view.can_create_agents;
  return (
    <div className="app-shell">
      <header className="app-top">
        <AppBrand href="/home" />
        <span className="app-top__right">
          <ThemeToggle showLabel={false} />
          <AccountMenu me={me} handle={view.handle} guest={guest} placement="top" />
        </span>
      </header>
      <nav className="app-nav" aria-label="Playroom">
        <div className="app-nav__brand">
          <AppBrand href="/home" />
        </div>
        <ul className="app-nav__tabs">
          {TABS.map((t) => (
            <li key={t.id}>
              <Link
                className="app-nav__tab"
                href={t.href}
                aria-current={t.id === tab ? 'page' : undefined}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="22"
                  height="22"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  {t.icon}
                </svg>
                <span>{t.label}</span>
                {t.id === 'activity' && waiting > 0 && (
                  <span className="app-nav__dot">
                    <span className="sr-only">{headline(waiting)}</span>
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
        <div className="app-nav__me">
          <AccountMenu me={me} handle={view.handle} guest={guest} placement="foot" />
          <ThemeToggle showLabel={false} />
        </div>
      </nav>
      <main className="app-main">{children}</main>
    </div>
  );
}
