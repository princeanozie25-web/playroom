'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Face } from '../Face';
import { ownerLine, ownerTag, peopleLine } from '../room-people';
import {
  ASKABLE,
  CAST,
  CAST_ORDER,
  HELPED,
  HELPED_SUMMARY,
  INVITATION,
  OPENING,
  QUESTION,
  RECIPIENTS,
  afterAsking,
  tagOf,
  type CastId,
  type Line,
  type Part,
} from './sample-room';

// THE SAMPLE ROOM, PLAYABLE.
//
// A visitor reads four messages, takes one turn as Sam, and watches the question find the member
// who knows the answer. Then one action waits for Sam, and the finished invitation can show who
// shaped it. It is drawn with the real room's own face and name parts, so what the page promises
// and what a room looks like are the same thing.
//
// NOTHING HERE LEAVES THE PAGE. There is no request, no model and no account: it is a script
// (sample-room.ts) played with timers, and the room says so in its own header.

type Stage = 'opening' | 'playing' | 'waiting' | 'approved';

/** How long a member appears to be replying before their line arrives. */
const REPLY_MS = 950;
/** How long each contribution stays lit while "Who helped?" plays. */
const HELPED_MS = 1100;

function prefersStill(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function Parts({ parts }: { parts: Part[] }) {
  return (
    <>
      {parts.map((part, i) =>
        typeof part === 'string' ? (
          <span key={i}>{part}</span>
        ) : (
          <span key={i} className="meet-tag" data-accent={CAST[part.tag].accent ?? undefined}>
            {tagOf(part.tag)}
          </span>
        ),
      )}
    </>
  );
}

export function SampleRoom() {
  const [stage, setStage] = useState<Stage>('opening');
  const [lines, setLines] = useState<Line[]>(OPENING);
  const [replying, setReplying] = useState<CastId | null>(null);
  const [reviewing, setReviewing] = useState(false);
  // How far "Who helped?" has played: 0 is not started, 1 to 4 is the contribution lit, 5 is done.
  const [helped, setHelped] = useState(0);
  const timers = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const endRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const later = (fn: () => void, ms: number): void => {
    timers.current.push(setTimeout(fn, ms));
  };

  /** Bring lines in one at a time, each after its speaker has been seen replying. */
  const play = useCallback((incoming: Line[], done: () => void): void => {
    if (prefersStill()) {
      setLines((have) => [...have, ...incoming]);
      done();
      return;
    }
    const [first, ...rest] = incoming;
    if (!first) {
      setReplying(null);
      done();
      return;
    }
    setReplying(first.by);
    later(() => {
      setLines((have) => [...have, first]);
      setReplying(null);
      play(rest, done);
    }, REPLY_MS);
  }, []);

  // Keep the newest line in view inside the room, without moving the page itself.
  useEffect(() => {
    if (stage === 'opening') return;
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [lines, replying, stage, helped]);

  // THE VISITOR'S WORDS ARE NEVER REWRITTEN, because the visitor does not type any. The question is
  // fixed and what they choose is who to ask, which is the choice the room is about. An earlier
  // version took free text and kept only the tag from it, quietly turning "can you ring Dad?" into
  // "who's left?" under the visitor's own name.
  const ask = (asked: CastId): void => {
    if (stage !== 'opening') return;
    const [question, ...replies] = afterAsking(asked);
    setLines((have) => [...have, question]);
    setStage('playing');
    play(replies, () => setStage('waiting'));
  };

  const approve = (): void => {
    setStage('approved');
    setReviewing(false);
    setLines((have) => [...have, { id: 'approval', by: 'sam', parts: [] }]);
  };

  const playHelped = (): void => {
    if (prefersStill()) {
      setHelped(HELPED.length + 1);
      return;
    }
    const step = (n: number): void => {
      setHelped(n);
      if (n <= HELPED.length) later(() => step(n + 1), HELPED_MS);
    };
    step(1);
  };

  const litLine = helped >= 1 && helped <= HELPED.length ? HELPED[helped - 1].line : null;
  const helpedDone = helped > HELPED.length;
  const stepOf = (lineId: string): number => HELPED.findIndex((h) => h.line === lineId) + 1;
  const members = CAST_ORDER.map((id) => CAST[id]);

  return (
    <section className="meet-room" aria-labelledby="meet-room-title" data-stage={stage}>
      <header className="meet-room__head">
        <div className="meet-room__who">
          <h2 id="meet-room-title" className="meet-room__title">
            Mum’s surprise 60th
          </h2>
          <p className="meet-room__people">
            <span className="face-stack" aria-hidden="true">
              {members.map((m) => (
                <Face key={m.id} member={m} name={m.id} size="sm" />
              ))}
            </span>
            {peopleLine(members)}
          </p>
        </div>
        <p className="meet-room__demo">A sample room · nothing leaves this page</p>
      </header>

      <ol className="meet-thread" aria-label="The conversation so far">
        {lines.map((line) => {
          const who = CAST[line.by];
          if (line.id === 'approval') {
            return (
              <li
                key={line.id}
                className="meet-settled"
                data-lit={litLine === line.id || undefined}
              >
                {helped >= stepOf(line.id) && stepOf(line.id) > 0 && (
                  <span className="meet-step">{stepOf(line.id)}</span>
                )}
                <strong>Sam approved once.</strong> The signature is recorded. Nothing was sent:
                Playroom does not send email yet.
              </li>
            );
          }
          return (
            <li
              key={line.id}
              className="meet-line"
              data-accent={who.accent ?? undefined}
              data-lit={litLine === line.id || undefined}
            >
              <Face member={who} name={who.id} />
              <div className="meet-line__main">
                <p className="meet-line__by">
                  <span className="meet-line__name">{who.display_name}</span>
                  {ownerTag(who) !== '' ? (
                    <span className="meet-line__owner">{ownerTag(who)}</span>
                  ) : (
                    <span className="meet-line__sub">{ownerLine(who)}</span>
                  )}
                  {helped >= stepOf(line.id) && stepOf(line.id) > 0 && (
                    <span className="meet-step">
                      {stepOf(line.id)}
                      <span className="meet-step__what">{HELPED[stepOf(line.id) - 1].what}</span>
                    </span>
                  )}
                </p>
                <p className="meet-line__text">
                  <Parts parts={line.parts} />
                </p>
                {line.draft && (
                  <div className="meet-invite">
                    <p className="meet-invite__to">To {RECIPIENTS.join(', ')}</p>
                    <p className="meet-invite__text">{INVITATION}</p>
                    {stage === 'approved' && (
                      <div className="meet-invite__foot">
                        <button
                          type="button"
                          className="meet-helped"
                          onClick={playHelped}
                          disabled={helped >= 1 && !helpedDone}
                        >
                          Who helped?
                        </button>
                        {helpedDone && <p className="meet-helped__summary">{HELPED_SUMMARY}</p>}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
        {replying && (
          <li
            className="meet-line meet-line--replying"
            data-accent={CAST[replying].accent ?? undefined}
          >
            <Face member={CAST[replying]} name={replying} />
            <div className="meet-line__main">
              <p className="meet-line__by">
                <span className="meet-line__name">{CAST[replying].display_name}</span>
                <span className="meet-replying">is replying…</span>
              </p>
            </div>
          </li>
        )}
        <li ref={endRef} className="meet-thread__end" aria-hidden="true" />
      </ol>

      {/* Announced once per change, for a reader who cannot see lines arriving. */}
      <p className="meet-visually-hidden" role="status" aria-live="polite">
        {stage === 'waiting'
          ? 'Claude needs Sam’s approval to email Jo, Nan and Leo.'
          : stage === 'approved'
            ? 'Sam approved once. Nothing was sent.'
            : replying
              ? `${CAST[replying].display_name} is replying.`
              : ''}
      </p>

      <footer className="meet-dock">
        {stage === 'waiting' && (
          <div className="meet-waiting">
            <div className="meet-waiting__row">
              <p className="meet-waiting__text">
                <strong>Claude needs Sam’s approval to email Jo, Nan and Leo.</strong>
                <span>Approving here records a signature and sends nothing.</span>
              </p>
              <div className="meet-waiting__actions">
                <button
                  type="button"
                  className="meet-quiet"
                  aria-expanded={reviewing}
                  aria-controls="meet-review"
                  onClick={() => setReviewing((open) => !open)}
                >
                  Review
                </button>
                <button type="button" className="meet-approve" onClick={approve}>
                  Approve once
                </button>
              </div>
            </div>
            {reviewing && (
              <dl id="meet-review" className="meet-review">
                <div>
                  <dt>To</dt>
                  <dd>{RECIPIENTS.join(', ')}</dd>
                </div>
                <div>
                  <dt>Message</dt>
                  <dd>{INVITATION}</dd>
                </div>
                <div>
                  <dt>Why you’re asked</dt>
                  <dd>
                    Claude wears Sam’s badge. It lets Claude draft on its own. Sending something
                    outside the room needs Sam, each time.
                  </dd>
                </div>
              </dl>
            )}
          </div>
        )}

        {stage === 'opening' ? (
          <div className="meet-composer" role="group" aria-labelledby="meet-turn">
            <p className="meet-composer__turn" id="meet-turn">
              Your turn as Sam. Ask who’s left:
            </p>
            <div className="meet-ask">
              {ASKABLE.map((id) => (
                <button
                  key={id}
                  type="button"
                  className="meet-ask__one"
                  data-accent={CAST[id].accent ?? undefined}
                  onClick={() => ask(id)}
                >
                  <Face member={CAST[id]} name={id} size="sm" />
                  <span className="meet-ask__who">
                    <span className="meet-ask__name">Ask {CAST[id].display_name}</span>
                    <span className="meet-ask__tag">{tagOf(id)}</span>
                    {/* The visible words are the button's name; whose agent it is follows for a
                        reader who cannot see the colour that says so. */}
                    <span className="meet-visually-hidden">
                      {CAST[id].kind === 'agent'
                        ? `, ${CAST[id].principal_name}’s agent`
                        : ', a person'}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <p className="meet-composer__after">
            {stage === 'approved'
              ? 'That’s the whole sample. A real room starts with someone you know.'
              : stage === 'waiting'
                ? 'One thing is waiting for Sam.'
                : 'The room is answering.'}
          </p>
        )}
      </footer>
    </section>
  );
}
