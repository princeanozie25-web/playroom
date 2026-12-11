'use client';

import type { DecisionEvent } from '@playroom/shared';
import { MemberName } from './MemberChip';
import { Panel } from './Panel';
import type { Principal, RosterMember } from './roster';
import { HOOK, pr } from './hooks';
import { decisionEffect, inspectionNotes, visibleText } from './decision-view';

// The DECISION card. It takes a `decision` event and renders what the fabric stopped, under
// whose badge it was evaluated, why it was stopped, and who has to sign.
//
// ITS ONLY INPUT IS A `decision` EVENT FROM THE LOG. There is no prop for "show a pretend
// one", no default payload, and no branch that fabricates a field. A surface that can display
// a block the fabric did not produce is the one thing this component may not become — and
// appearance work is exactly where that slips, because a nicer card invites a nicer story.
// The fixture route at /dev/decision-card exists so the layout can be iterated without
// inventing an event in a room; it is dev-only, 404s in production, and is never filmed.
//
// The api DOES emit `decision` — M-3's commands/requestAction.ts is the only construction
// site, and S0.6 filmed this card rendering from a real row in a real room.
//
// S06-N3 IS CLOSED HERE. The card said "Attempted by Claude", which asserts agency the
// product does not have: nothing lets an agent initiate a structured action, because
// `AgentTurnChunk` is text_delta | done | error with no tool-call channel, so a request is
// always issued ON a member's behalf by a caller. It now says "requested under Claude's
// badge" — true, because the request named Claude as its subject and was evaluated against
// Claude's badge, and it claims nothing about intent. The evaluation is real; the intent was
// never demonstrated, and the film's claims sheet had to spend a paragraph counteracting a
// label instead. A wording change was the whole fix, and it belonged in a slice about wording.
//
// Approve / deny are LIVE now (S2.2), but only for the REQUIRED SIGNER — the human bound to the
// decision's required principal. Everyone else sees status only, with the signer named; an agent never
// sees a live button. The affordance is a courtesy, not the authority: even a forged frame is refused
// server-side (commands/signDecision.ts), so showing the button to the right person is UX, and the
// check is elsewhere. Once answered, the card shows the OUTCOME in place of the buttons — the same
// decision, now approved or denied, never a second card.

// reason_code is DATA; these sentences are PRESENTATION.
//
// A REVIEWED LOOKUP TABLE, deliberately — it produced a false statement once and no test
// asserts prose, so the review is the control. The code arrives as an open string
// (CONTRIBUTING: open strings for taxonomies that grow), so an unknown code still renders as
// an explicit refusal rather than being dropped — the A4-F1 lesson applied to a table.
//
// Each sentence must be true of the VERDICT ALONE. None of them may mention who asked, what
// they intended, or what would have happened, because the event carries none of that.
const REASONS: Record<string, string> = {
  PROTECTED_ACTION: 'The badge grants this action, but a human has to sign for it.',
  OUT_OF_SCOPE: 'The badge does not grant this action.',
  BADGE_EXPIRED: 'The badge this was checked against has expired.',
  NO_BADGE: 'There is no badge for this member, so there is no authority to act under.',
  CONDITION_UNMET: 'A condition required by the badge has not been established yet.',
};

const FALLBACK_REASON = 'This was refused.';

/**
 * TEXT SOMEONE ELSE WROTE, SHOWN EXACTLY AS SENT.
 *
 * The destination, the content and the task on a decision come from whoever asked. They are set
 * apart from the card's own sentences so a signer can always tell the two voices apart: the card
 * speaks in prose, the request speaks inside a box. Nothing in the box is interpreted — no links,
 * no formatting — and characters that would hide or reorder text are shown as their code points
 * (see `visibleText`). Long content scrolls inside the box; all of it is there, and the count says
 * how much.
 */
function Supplied({
  part,
  text,
}: {
  part: 'destination' | 'content' | 'task' | 'subject';
  text: string;
}) {
  const shown = visibleText(text);
  const count = [...text].length;
  return (
    <div className="decision-supplied" data-pr-part={part} {...pr(HOOK.decisionSupplied)}>
      <pre
        className="decision-supplied__text"
        // A scrolling region has to be reachable by keyboard, or its lower half is unreadable to
        // anyone not using a pointer.
        tabIndex={0}
        role="group"
        aria-label={`The ${part}, exactly as sent`}
      >
        {shown}
      </pre>
      {count > 280 && (
        <span className="decision-supplied__count">
          {count.toLocaleString('en-GB')} characters. Scroll to read all of it.
        </span>
      )}
    </div>
  );
}

export function DecisionCard({
  event,
  resolution,
  signedBy,
  roster,
  principals = [],
  viewer,
  onSign,
}: {
  event: DecisionEvent;
  /** The decision's answer once a human has signed (S2.2), or null while it is still pending. */
  resolution: 'APPROVED' | 'DENIED' | null;
  /** The member who signed, once answered. */
  signedBy: string | null;
  roster: RosterMember[];
  principals?: Principal[];
  /** The member reading this page, so the card can offer the button only to the required signer. */
  viewer: string | null;
  /** Send the co-signature. Optional so the dev fixture (a server component) can render without one. */
  onSign?: (decisionId: string, resolution: 'APPROVED' | 'DENIED') => void;
}) {
  const p = event.payload;
  const subject = roster.find((m) => m.id === p.subject);
  // The requester, if they are in the roster. `MemberName` renders a human without an accent and
  // with a different marker shape, so "who asked" and "under whose badge" are distinguishable
  // by looking rather than by reading the words between them.
  const requester = roster.find((m) => m.id === p.requested_by);
  // A principal renders as a NAME. Absent from config, it renders nothing at all rather than
  // falling back to `principal:prince` — an internal identifier in front of a viewer is the
  // same category error `badge_label` was.
  const signer = principals.find((x) => x.id === p.required_signer);
  // Is the VIEWER the required signer — the human bound to the decision's required principal? Only
  // then is the button live. Mirrors the server's check (commands/signDecision.ts); it is a courtesy
  // affordance, not the authority, so a wrong guess here is refused rather than obeyed. An agent that
  // happens to share the principal is excluded by the human-kind check, exactly as on the server.
  const viewerMember = roster.find((m) => m.id === viewer);
  const isSigner =
    !!p.required_signer &&
    viewerMember?.kind === 'human' &&
    viewerMember.principal === p.required_signer;
  const signedByMember = signedBy ? roster.find((m) => m.id === signedBy) : undefined;
  // WHAT APPROVING WOULD DO, read off the event and nothing else (see decision-view.ts).
  const effect = decisionEffect(p);
  const notes = inspectionNotes(p);
  // Who a held summon would wake, and whose agent that is. Named from the roster; an id the roster
  // does not know is shown as the id, never dressed up as a member.
  const woken = effect.kind === 'summon' ? roster.find((m) => m.id === effect.member) : undefined;
  // The member's own name already carries its owner when the roster knows it ("Sol (Jerry)"); the
  // owner is spelled out here only when it does not, so the card never says it twice.
  const wokenOwner =
    woken && !woken.principal_name ? principals.find((x) => x.id === woken.principal) : undefined;
  // WHERE THE DECISION STANDS, because the sentence about its effect has to be true at every stage:
  // still open ("if you approve…"), approved, denied, or never a question at all (an ALLOW or a
  // BLOCK). An answered card that still said "if you approve" would be describing a choice that
  // no longer exists.
  const stage: 'open' | 'approved' | 'denied' | 'ruled' =
    resolution === 'APPROVED'
      ? 'approved'
      : resolution === 'DENIED'
        ? 'denied'
        : p.decision === 'CO_SIGN'
          ? 'open'
          : 'ruled';
  // Why the inert Approve/Deny are inert: a claim on a specific person. Sourced from the required
  // signer — the same source the visible "Awaiting …" line reads — so the control and the sentence
  // beside it cannot disagree about who the room is waiting on.

  return (
    <Panel
      as="section"
      className="decision"
      hook={HOOK.decision}
      aria-label={`${resolution === 'APPROVED' ? 'Approved decision' : resolution === 'DENIED' ? 'Denied decision' : 'Decision required'}: ${p.action} (${p.decision_id})`}
    >
      <div className="decision-kicker">
        Decision · <span {...pr(HOOK.decisionVerdict)}>{p.decision}</span>
      </div>

      <div className="decision-action" {...pr(HOOK.decisionAction)}>
        <code>{p.action}</code>
      </div>

      {/* Sentences a person would say, not a form. The uppercase grey field labels —
          ATTEMPTED BY / STOPPED BECAUSE / REQUIRES / UNDER BADGE — were what made this
          read as a database row with a border. */}
      {/* THE SENTENCE THE RECORD NOW SUPPORTS (S1.3).
          It read "Requested under Claude's badge." — true about the badge, silent about who
          asked, and S12-N2 meant the room could not have said more honestly: any authenticated
          member could name any other as the subject. Both halves are proven now — the requester
          by their credential (S1.2), the attribution by a task or handoff record (S13-3) — so the
          card names both. A decision event whose subject nothing justifies does not exist: the
          request is refused before the evaluator runs. */}
      <p className="decision-line">
        Requested by <MemberName member={requester} name={p.requested_by} /> under{' '}
        {/* An agent asking under its own badge is the ordinary case. Naming it twice in one
            sentence read as two different members. */}
        {p.requested_by === p.subject ? (
          'its own badge.'
        ) : (
          <>
            <MemberName member={subject} name={p.subject} />
            {"'s badge."}
          </>
        )}
      </p>

      {/* THE WHOLE ACTION, BEFORE THE REASON AND BEFORE THE BUTTONS.
          The card showed `x.reply` and two buttons. Where it would go, what it would say and who
          it would wake were in the event and never on screen. A signature is only worth something
          if the signer could see what they were signing, so it is all here, in the order a person
          asks: what happens, where, and what exactly. */}
      <div className="decision-effect" data-pr-effect={effect.kind} {...pr(HOOK.decisionEffect)}>
        {effect.kind === 'write' && (
          <>
            <p className="decision-line">
              {stage === 'open' && <>If you approve, Playroom sends this </>}
              {stage === 'approved' && <>Approved to send as </>}
              {stage === 'denied' && <>Denied, so nothing was sent. This </>}
              {stage === 'ruled' && <>This asked to send a </>}
              <code>{effect.medium}</code>
              {stage === 'denied' ? ' was going to:' : ' to:'}
            </p>
            <Supplied part="destination" text={effect.target} />
            <p className="decision-line">It says:</p>
            <Supplied part="content" text={effect.body} />
          </>
        )}
        {effect.kind === 'summon' && (
          <>
            <p className="decision-line">
              {stage === 'open' && <>If you approve, Playroom wakes </>}
              {stage === 'approved' && <>Approved to wake </>}
              {stage === 'denied' && <>Denied, so nobody was woken. This asked for </>}
              {stage === 'ruled' && <>This asked to wake </>}
              <MemberName member={woken} name={effect.member} />
              {wokenOwner ? <>, {wokenOwner.display_name}&#8217;s agent,</> : null} to do this:
            </p>
            <Supplied part="task" text={effect.intent} />
          </>
        )}
        {effect.kind === 'record' && (
          <>
            <p className="decision-line">It is about:</p>
            <Supplied part="subject" text={p.resource} />
            {stage === 'open' && (
              <p className="decision-line decision-quiet">
                Approving records your signature. Playroom has nothing wired to carry this action
                out yet, so nothing is sent or run.
              </p>
            )}
            {stage === 'approved' && (
              <p className="decision-line decision-quiet">
                The signature is recorded. Playroom has nothing wired to carry this action out yet,
                so nothing was sent or run.
              </p>
            )}
          </>
        )}
      </div>

      {notes.length > 0 && (
        <ul className="decision-checks" {...pr(HOOK.decisionChecks)}>
          {notes.map((n) => (
            <li key={n.text} className="decision-check" data-pr-tone={n.tone}>
              {n.text}
            </li>
          ))}
          {notes.some((n) => n.tone === 'flag') && (
            <li className="decision-check decision-check--rule">
              Playroom flags this and does not block it. The call is yours.
            </li>
          )}
        </ul>
      )}

      <p className="decision-line" {...pr(HOOK.decisionReason)}>
        {REASONS[p.reason_code] ?? FALLBACK_REASON}{' '}
        <span className="decision-code" {...pr(HOOK.decisionCode)}>
          {p.reason_code}
        </span>
      </p>

      {/* ONLY WHILE IT IS STILL A QUESTION. A signed card went on saying "Needs a signature from
          Sam" directly above "Approved by Sam", which reads as a product that lost track of its
          own state. Once answered, the outcome line below is the whole statement. */}
      {p.required_signer && stage === 'open' && (
        <p className="decision-line decision-needs" {...pr(HOOK.decisionSigner)}>
          {/* Unnamed rather than misnamed. If config does not name this principal, the card
              says a signature is needed WITHOUT naming anyone — the first draft fell back to
              the subject's own display name, which would have read as Claude signing for
              itself: a fabricated authority relationship, which is the precise failure this
              component exists to prevent. */}
          {signer ? (
            <>
              Needs a signature from <strong>{signer.display_name}</strong>.
            </>
          ) : (
            <>Needs a signature from the principal this badge names.</>
          )}
        </p>
      )}

      {/* The proof, and it stays on screen: quiet, monospace, truncated, not competing
          with the sentence above it. */}
      <p className="decision-hash" {...pr(HOOK.decisionHash)}>
        {p.effective_badge_hash ? (
          <>
            under badge{' '}
            {/* Truncated for the sentence, but the FULL hash is in the DOM (title + sr-only): a hash you
                can only half-read is a hash you cannot trust — BadgeSurface's rule, kept here too. */}
            <code title={p.effective_badge_hash}>{p.effective_badge_hash.slice(0, 23)}&#8230;</code>
            <span className="sr-only"> (full hash {p.effective_badge_hash})</span>
          </>
        ) : (
          'no badge was in force'
        )}
      </p>

      <div className="decision-actions" {...pr(HOOK.decisionActions)}>
        {resolution ? (
          // ANSWERED — the card shows the outcome, not the buttons. The decision is done, in place.
          <span className="decision-resolved" data-pr-resolution={resolution}>
            {resolution === 'APPROVED' ? 'Approved' : 'Denied'}
            {signedByMember ? <> by {signedByMember.display_name}</> : null}
          </span>
        ) : isSigner ? (
          // LIVE, and only for the required signer (S2.2). The frame carries no identity claim — who
          // is signing is the socket's authenticated member, which the server reads for itself.
          <>
            <button
              className="decision-approve"
              type="button"
              onClick={() => onSign?.(p.decision_id, 'APPROVED')}
            >
              Approve once
            </button>
            <button
              className="decision-deny"
              type="button"
              onClick={() => onSign?.(p.decision_id, 'DENIED')}
            >
              Deny
            </button>
          </>
        ) : (
          // STATUS ONLY for everyone else. Disabled action buttons looked like broken controls and
          // implied that this viewer almost had authority. The signer is named; no unavailable act
          // is presented as a control.
          <span className="decision-pending">
            {signer ? (
              <>
                Awaiting {signer.display_name} to approve or deny {p.action}
              </>
            ) : (
              <>Awaiting the named principal to approve or deny {p.action}</>
            )}
          </span>
        )}
      </div>

      {/* ONE SIGNATURE, ONE ACTION. True of every decision: a resolution is single-use in the
          database, so there is no standing approval to give by accident. Said only to the person
          who can sign, and only while the question is open. */}
      {!resolution && isSigner && (
        <p className="decision-once">Your signature covers this one action and cannot be reused.</p>
      )}

      {/* THE RECEIPT — the third pillar made visible in the room. "Receipts preserve why" is taught on the
          landing but a resolved decision used to just say "Approved by X" and stop. A resolved decision
          leaves durable evidence: its id (the reference into the append-only audit chain, A3) and the
          badge hash it ran under. Both are selectable/copyable and carry the full hash for AT — so the
          outcome the product exists to produce is inspectable where it happens, not only claimed. */}
      {resolution && (
        <p className="decision-receipt">
          <span className="decision-receipt__label">Receipt</span>
          <code className="decision-receipt__id">{p.decision_id}</code>
          {p.effective_badge_hash && (
            <>
              <span aria-hidden="true"> · </span>
              <code className="decision-receipt__hash" title={p.effective_badge_hash}>
                {p.effective_badge_hash.slice(0, 15)}&#8230;
              </code>
              <span className="sr-only">under badge {p.effective_badge_hash}</span>
            </>
          )}
        </p>
      )}
    </Panel>
  );
}
