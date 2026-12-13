import { agentFace } from '@playroom/shared';
import Link from 'next/link';
import {
  headline,
  relativeTime,
  type AttentionView,
  type NeedsYouItem,
  type RoomItem,
} from '../attention';
import { visibleText } from '../decision-view';
import { HOOK, pr } from '../hooks';
import { Face, type FaceMember } from '../Face';
import { principalAccent } from '../badge';
import { AgentTools } from './AgentTools';
import type { HomeTab } from './HomeShell';
import { RoomTime } from './RoomTime';
import { ClaimHandle } from './ClaimHandle';

// THE HOME SCREEN: NEEDS YOU, WORKING, DONE.
//
// One glance across every room. The order is the order of urgency, and the screen ENDS: after the
// last group it says that is everything, so a person can put the phone down knowing nothing else
// is waiting. There is no feed here and nothing to scroll for.
//
// A plain component with no state: it renders the view it is given at the time it is given. The
// page (a server component) fetches; `Refresher` re-asks on a timer. Text that came from a request
// (what an action is about, where a write would go) is shown in the same boxed, uninterpreted way
// the approval card shows it, and a signature is never given here — each row opens the room, where
// the card shows the whole action.

function name(view: AttentionView, id: string): string {
  return view.names[id] ?? id;
}

function Ask({ view, item }: { view: AttentionView; item: NeedsYouItem }) {
  const e = item.effect;
  return (
    <>
      <p className="hub-row__line">
        <strong>{name(view, item.subject)}</strong>
        {e.kind === 'write' && (
          <>
            {' '}
            wants to send a <code>{e.medium}</code> to
          </>
        )}
        {e.kind === 'summon' && (
          <>
            {' '}
            wants to wake <strong>{name(view, e.member)}</strong>
          </>
        )}
        {e.kind === 'record' && (
          <>
            {' '}
            asks for <code>{item.action}</code> on
          </>
        )}
      </p>
      {e.kind === 'write' && <span className="hub-supplied">{visibleText(e.target)}</span>}
      {e.kind === 'record' && <span className="hub-supplied">{visibleText(e.resource)}</span>}
    </>
  );
}

/** Who said the last thing, as the list names them: "You", "Jerry", or "Sol [jerry]". */
function speaker(view: AttentionView, id: string): string {
  if (id === view.member_id) return 'You';
  const owner = /\[([^[\]]+)\]$/.exec(view.handles[id] ?? '');
  return owner ? `${name(view, id)} [${owner[1]}]` : name(view, id);
}

function faceOf(m: NonNullable<RoomItem['members']>[number]): FaceMember {
  const colour = principalAccent(m.ordinal);
  return {
    id: m.id,
    kind: m.kind,
    display_name: m.display_name,
    face: m.face,
    accent: m.kind === 'agent' ? colour : null,
    colour,
  };
}

// ROOMS, AS A LIST OF CONVERSATIONS YOU CAN GO BACK TO: who is in each, the last thing said and
// when, a small dot where something is new to you, and the one thing that cannot wait (a signature
// only you can give) on the room it belongs to. Nothing here is counted and nothing is ranked.
function Rooms({ view }: { view: AttentionView }) {
  return (
    <div className="rooms">
      <header className="rooms-head">
        <h1>Rooms</h1>
        <p className="rooms-new">
          <Link className="rooms-new__join" href="/join">
            Join with a code
          </Link>
          <Link className="rooms-new__main" href="/start">
            New room
          </Link>
        </p>
      </header>
      {view.rooms.length === 0 ? (
        <p className="rooms-empty" {...pr(HOOK.hubRooms)}>
          You are not in a room yet. Start one, or join a friend’s with the code they sent you.
        </p>
      ) : (
        <ul className="rooms-list" {...pr(HOOK.hubRooms)}>
          {view.rooms.map((room) => {
            const replying = view.working.find((w) => w.room_id === room.id);
            const asks = view.needs_you.filter((n) => n.room_id === room.id);
            return (
              <li
                key={room.id}
                className="rooms-row"
                {...(room.unread ? { 'data-unread': '' } : {})}
              >
                <Link className="rooms-row__open" href={`/r/${room.id}`}>
                  <span className="rooms-row__faces" aria-hidden="true">
                    {(room.members ?? []).slice(0, 4).map((m) => (
                      <Face key={m.id} member={faceOf(m)} name={m.display_name} size="sm" />
                    ))}
                  </span>
                  <span className="rooms-row__text">
                    <span className="rooms-row__top">
                      <span className="rooms-row__title">{room.title}</span>
                      {!replying && room.last && <RoomTime at={room.last.at} />}
                      {room.unread && (
                        <span className="rooms-row__dot">
                          <span className="sr-only">New since you last looked</span>
                        </span>
                      )}
                    </span>
                    <span className="rooms-row__last">
                      {replying ? (
                        <>
                          <b>{speaker(view, replying.member)}</b> is replying…
                        </>
                      ) : room.last ? (
                        <>
                          <b>{speaker(view, room.last.author)}:</b> {visibleText(room.last.text)}
                        </>
                      ) : (
                        'Nothing said yet'
                      )}
                    </span>
                  </span>
                </Link>
                {asks.length > 0 && (
                  <p className="rooms-row__ask">
                    <span className="rooms-row__diamond" aria-hidden="true" />
                    <span>
                      {asks.length === 1
                        ? 'Needs your signature'
                        : `${asks.length} things need your signature`}
                    </span>
                    <Link
                      className="rooms-row__review"
                      href={`/r/${room.id}#decision-${asks[0].decision_id}`}
                    >
                      Review<span className="sr-only"> in {room.title}</span>
                    </Link>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function HomeView({
  view,
  now,
  doorUrl,
  tab,
}: {
  view: AttentionView;
  /** Which of the three signed-in places this is. */
  tab: HomeTab;
  now: Date;
  /** The address an outside assistant connects to, shown when an agent is created. */
  doorUrl: string;
}) {
  const waiting = view.needs_you.length;
  return (
    <div className="hub" {...pr(HOOK.hub)}>
      {tab === 'activity' && (
        <header className="hub-head">
          <p className="hub-kicker">
            {name(view, view.member_id)}
            {view.handle && (
              <span className="hub-handle" {...pr(HOOK.hubHandle)}>
                @{view.handle}
              </span>
            )}
          </p>
          <h1 className="hub-title" {...pr(HOOK.hubHeadline)}>
            {headline(waiting)}
          </h1>
        </header>
      )}
      {tab === 'agents' && (
        <header className="hub-head">
          <h1 className="hub-title">Agents</h1>
        </header>
      )}
      {tab === 'rooms' && <Rooms view={view} />}

      {/* ONE-TIME, AND ONLY FOR SOMEONE WHO CAN: a person with a standing identity and no handle
          yet. Once claimed it never appears again. */}
      {tab === 'rooms' && view.can_claim_handle && <ClaimHandle agents={view.my_agents} />}

      {tab === 'activity' && (
        <>
          <section className="hub-group" aria-labelledby="hub-needs" {...pr(HOOK.hubNeedsYou)}>
            <h2 id="hub-needs" className="hub-group__title">
              Needs you <span className="hub-count">{waiting}</span>
            </h2>
            {waiting === 0 ? (
              <p className="hub-empty">No signatures are waiting on you.</p>
            ) : (
              <ul className="hub-list">
                {view.needs_you.map((item) => (
                  <li key={item.decision_id} className="hub-row" data-pr-state="needs-you">
                    <span className="hub-mark" aria-hidden="true" />
                    <div className="hub-row__body">
                      <Ask view={view} item={item} />
                      <p className="hub-row__meta">
                        In {item.room_title} · asked {relativeTime(item.asked_at, now)} · lapses{' '}
                        {relativeTime(item.expires_at, now)}
                      </p>
                    </div>
                    <Link
                      className="hub-open"
                      href={`/r/${item.room_id}#decision-${item.decision_id}`}
                    >
                      Review<span className="sr-only"> in {item.room_title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="hub-group" aria-labelledby="hub-working" {...pr(HOOK.hubWorking)}>
            <h2 id="hub-working" className="hub-group__title">
              Working <span className="hub-count">{view.working.length}</span>
            </h2>
            {view.working.length === 0 ? (
              <p className="hub-empty">No agent is replying right now.</p>
            ) : (
              <ul className="hub-list">
                {view.working.map((item) => (
                  <li
                    key={`${item.room_id}-${item.member}-${item.started_at}`}
                    className="hub-row"
                    data-pr-state="working"
                  >
                    <span className="hub-mark" aria-hidden="true" />
                    <div className="hub-row__body">
                      <p className="hub-row__line">
                        <strong>{name(view, item.member)}</strong> is replying
                      </p>
                      <p className="hub-row__meta">
                        In {item.room_title} · started {relativeTime(item.started_at, now)}
                      </p>
                    </div>
                    <Link className="hub-open hub-open--quiet" href={`/r/${item.room_id}`}>
                      Open<span className="sr-only"> {item.room_title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="hub-group" aria-labelledby="hub-done" {...pr(HOOK.hubDone)}>
            <h2 id="hub-done" className="hub-group__title">
              Done in the last day <span className="hub-count">{view.done.length}</span>
            </h2>
            {view.done.length === 0 ? (
              <p className="hub-empty">Nothing was signed or declined in the last day.</p>
            ) : (
              <ul className="hub-list">
                {view.done.map((item) => (
                  <li key={item.decision_id} className="hub-row" data-pr-state="done">
                    <span className="hub-mark" aria-hidden="true" />
                    <div className="hub-row__body">
                      <p className="hub-row__line">
                        <code>{item.action}</code>{' '}
                        {item.resolution === 'APPROVED' ? 'was approved' : 'was denied'} by{' '}
                        <strong>{name(view, item.signed_by)}</strong>
                      </p>
                      <p className="hub-row__meta">
                        In {item.room_title} · {relativeTime(item.answered_at, now)}
                      </p>
                    </div>
                    <Link className="hub-open hub-open--quiet" href={`/r/${item.room_id}`}>
                      Open<span className="sr-only"> {item.room_title}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {tab === 'agents' && (view.my_agents.length > 0 || view.can_create_agents) && (
        <section className="hub-group" aria-labelledby="hub-agents" {...pr(HOOK.hubAgents)}>
          <h2 id="hub-agents" className="hub-group__title">
            Your agents <span className="hub-count">{view.my_agents.length}</span>
          </h2>
          {view.can_create_agents ? (
            // SOMEONE WHO CAN MAKE AGENTS gets the working version: the same list, with the controls
            // to add one to a room, replace its secret, and create another.
            <AgentTools
              agents={view.my_agents}
              rooms={view.rooms}
              doorUrl={doorUrl}
              canClaimHandle={view.can_claim_handle}
            />
          ) : (
            <ul className="hub-agents">
              {view.my_agents.map((agent) => (
                <li key={agent.id} className="hub-agents__row">
                  <span className="hub-agents__face" aria-hidden="true">
                    {agentFace(agent.face)}
                  </span>
                  <div className="hub-agents__who">
                    <span className="hub-agents__name">{agent.display_name}</span>
                    {agent.handle ? (
                      <code className="hub-agents__handle">@{agent.handle}</code>
                    ) : (
                      <span className="hub-agents__none">no address yet</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* THE END, SAID OUT LOUD. A screen that could always have more is a screen people keep
          checking; this one tells you when you have seen all of it. */}
      {tab === 'activity' && (
        <p className="hub-end" {...pr(HOOK.hubEnd)}>
          {waiting === 0 ? 'That is everything. Nothing is waiting on you.' : 'That is everything.'}
        </p>
      )}
    </div>
  );
}
