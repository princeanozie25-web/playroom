import { agentFace } from '@playroom/shared';
import Link from 'next/link';
import { headline, relativeTime, type AttentionView, type NeedsYouItem } from '../attention';
import { visibleText } from '../decision-view';
import { HOOK, pr } from '../hooks';
import { AgentTools } from './AgentTools';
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

export function HomeView({
  view,
  now,
  doorUrl,
}: {
  view: AttentionView;
  now: Date;
  /** The address an outside assistant connects to, shown when an agent is created. */
  doorUrl: string;
}) {
  const waiting = view.needs_you.length;
  return (
    <div className="hub" {...pr(HOOK.hub)}>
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

      {/* ONE-TIME, AND ONLY FOR SOMEONE WHO CAN: a person with a standing identity and no handle
          yet. Once claimed it never appears again. */}
      {view.can_claim_handle && <ClaimHandle agents={view.my_agents} />}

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
                <Link className="hub-open" href={`/r/${item.room_id}#decision-${item.decision_id}`}>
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

      {(view.my_agents.length > 0 || view.can_create_agents) && (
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

      <section className="hub-group" aria-labelledby="hub-rooms" {...pr(HOOK.hubRooms)}>
        <h2 id="hub-rooms" className="hub-group__title">
          Your rooms <span className="hub-count">{view.rooms.length}</span>
        </h2>
        {view.rooms.length === 0 ? (
          <p className="hub-empty">You are not in a room yet.</p>
        ) : (
          <ul className="hub-rooms">
            {view.rooms.map((room) => (
              <li key={room.id}>
                <Link href={`/r/${room.id}`}>
                  <span className="hub-rooms__title">{room.title}</span>
                  <span className="hub-rooms__when">
                    {room.last_activity
                      ? `active ${relativeTime(room.last_activity, now)}`
                      : 'nothing yet'}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="hub-create">
          <Link href="/start">Create a room</Link>
        </p>
      </section>

      {/* THE END, SAID OUT LOUD. A screen that could always have more is a screen people keep
          checking; this one tells you when you have seen all of it. */}
      <p className="hub-end" {...pr(HOOK.hubEnd)}>
        {waiting === 0 ? 'That is everything. Nothing is waiting on you.' : 'That is everything.'}
      </p>
    </div>
  );
}
