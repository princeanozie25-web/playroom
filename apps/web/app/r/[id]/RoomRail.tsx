'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AppBrand } from '../../AppBrand';
import type { AttentionView } from '../../attention';
import { principalAccent } from '../../badge';
import { visibleText } from '../../decision-view';
import { Face, type FaceMember } from '../../Face';
import { HOOK, pr } from '../../hooks';
import { AccountMenu } from '../../home/AccountMenu';
import { faceOf, nameOf, speaker } from '../../home/room-rows';

// YOUR OTHER ROOMS, BESIDE THE ONE YOU ARE IN. Wide screens only.
//
// On a phone a conversation is the whole screen and a back arrow leaves it. On a wide screen that
// left a person with no way to see that another room had something new, or that a signature was
// waiting on them, without leaving the conversation to look. This column is the list of rooms from
// Rooms, narrower, with the way to Activity and Agents and yourself at its foot.
//
// It is drawn from the view the page read on the server, and asks again every half minute while it
// is on screen. The room you are in is never marked as new to you: you are looking at it.

const WIDE = '(min-width: 1180px)';
const EVERY_MS = 30_000;

export function RoomRail({ initial, current }: { initial: AttentionView; current: string }) {
  const [view, setView] = useState(initial);

  useEffect(() => {
    let gone = false;
    const wide = window.matchMedia(WIDE);
    const ask = async (): Promise<void> => {
      // A column nobody can see does not need a fresh answer.
      if (!wide.matches || document.visibilityState !== 'visible') return;
      try {
        const res = await fetch('/api/attention', { cache: 'no-store' });
        if (!res.ok) return;
        const next = (await res.json()) as AttentionView;
        if (!gone) setView(next);
      } catch {
        /* keep what is shown; the next ask may get through */
      }
    };
    const timer = window.setInterval(() => void ask(), EVERY_MS);
    const shown = (): void => void ask();
    document.addEventListener('visibilitychange', shown);
    return () => {
      gone = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', shown);
    };
  }, []);

  const me: FaceMember = {
    id: view.member_id,
    kind: 'human',
    display_name: nameOf(view, view.member_id),
    colour: view.ordinal == null ? null : principalAccent(view.ordinal),
  };
  const waiting = view.needs_you.length;

  return (
    <aside className="room-rail" aria-label="Your rooms" {...pr(HOOK.roomRail)}>
      <div className="room-rail__brand">
        <AppBrand href="/home" />
      </div>
      <div className="room-rail__head">
        <Link className="room-rail__title" href="/home">
          Rooms
        </Link>
        <Link className="room-rail__new" href="/start" aria-label="New room">
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
        </Link>
      </div>
      <ul className="room-rail__list">
        {view.rooms.map((room) => {
          const here = room.id === current;
          const replying = view.working.find((w) => w.room_id === room.id);
          const asks = view.needs_you.filter((n) => n.room_id === room.id).length;
          const unread = room.unread === true && !here;
          return (
            <li key={room.id}>
              <Link
                className="room-rail__row"
                href={`/r/${room.id}`}
                aria-current={here ? 'page' : undefined}
              >
                <span className="rooms-row__faces" aria-hidden="true">
                  {(room.members ?? []).slice(0, 4).map((m) => (
                    <Face key={m.id} member={faceOf(m)} name={m.display_name} size="sm" />
                  ))}
                </span>
                <span className="room-rail__text">
                  <span className="room-rail__top">
                    <span className="room-rail__name">{room.title}</span>
                    {asks > 0 ? (
                      <span className="room-rail__ask">
                        <span className="sr-only">Needs your signature</span>
                      </span>
                    ) : (
                      unread && (
                        <span className="room-rail__dot">
                          <span className="sr-only">New since you last looked</span>
                        </span>
                      )
                    )}
                  </span>
                  <span className="room-rail__last">
                    {replying ? (
                      <>{speaker(view, replying.member)} is replying…</>
                    ) : room.last ? (
                      <>
                        {speaker(view, room.last.author)}: {visibleText(room.last.text)}
                      </>
                    ) : (
                      'Nothing said yet'
                    )}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      <ul className="room-rail__places">
        <li>
          <Link className="app-nav__tab" href="/home/activity">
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
              <path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" />
            </svg>
            <span>Activity</span>
            {waiting > 0 && (
              <span className="app-nav__dot">
                <span className="sr-only">
                  {waiting === 1 ? '1 thing needs you' : `${waiting} things need you`}
                </span>
              </span>
            )}
          </Link>
        </li>
        <li>
          <Link className="app-nav__tab" href="/home/agents">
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
              <rect x="5" y="8" width="14" height="11" rx="3" />
              <path d="M12 8V4.5M9.5 13.5h.01M14.5 13.5h.01" />
            </svg>
            <span>Agents</span>
          </Link>
        </li>
      </ul>
      <div className="room-rail__me">
        <AccountMenu
          me={me}
          handle={view.handle}
          guest={!view.can_create_agents}
          placement="foot"
        />
      </div>
    </aside>
  );
}
