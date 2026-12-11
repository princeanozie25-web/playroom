import type { DecisionEvent } from '@playroom/shared';

// WHAT A DECISION WOULD DO, IN THE TERMS A PERSON SIGNS FOR.
//
// The card used to show the action's name and nothing else: `x.reply`, Approve, Deny. Where it
// would go, what it would say and who it would wake were all in the event and none of it reached
// the screen, so the one human check in the product was a signature on a label.
//
// Pure functions, no React: the card renders what these return and adds nothing of its own. Every
// field comes from the recorded `decision` event. Nothing here invents a sentence the event does
// not support.

export type DecisionPayload = DecisionEvent['payload'];

/**
 * Characters that change how text LOOKS without being visible themselves: control codes, zero-width
 * marks, and the direction overrides that can make a line read backwards. Text on this card was
 * written by whoever asked, and the signer has to see exactly what was sent, so each of these is
 * shown as its code point instead of being obeyed. Newlines and tabs are kept; they are layout a
 * person can see.
 */
const INVISIBLE =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­​-‏‪-‮⁠-⁤⁦-⁩﻿]/g;

export function visibleText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(
      INVISIBLE,
      (c) => `⟨U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`,
    );
}

/** What happens if the signer approves. One of three, decided by what the event holds. */
export type DecisionEffect =
  /** An outbound write: Playroom sends `body` to `target` through `medium`. */
  | { kind: 'write'; medium: string; target: string; body: string }
  /** A held summon: Playroom wakes `member` to do `intent`. */
  | { kind: 'summon'; member: string; intent: string }
  /**
   * Nothing is wired to carry the action out. Approving records the signature and runs nothing,
   * which is true of every action without an executor (a `pr.merge`, today).
   */
  | { kind: 'record' };

export function decisionEffect(p: DecisionPayload): DecisionEffect {
  const held = p.pending_action;
  if (held?.kind === 'write.perform') {
    return { kind: 'write', medium: held.medium, target: held.target, body: held.body };
  }
  if (held?.kind === 'summon.initiate') {
    return { kind: 'summon', member: held.member, intent: held.intent };
  }
  return { kind: 'record' };
}

/** One line about a scan Playroom ran. `flag` means it found something the signer should weigh. */
export interface InspectionNote {
  tone: 'clear' | 'flag';
  text: string;
}

const words = (kinds: string[]): string => kinds.map((k) => k.replace(/_/g, ' ')).join(', ');
const found = (n: number): string => (n === 1 ? '1 found' : `${n} found`);

/**
 * The scans recorded on this decision, as sentences. ONLY what the event carries: a decision with
 * no scan recorded returns nothing, because "scanned, all clear" on a card that was never scanned
 * is exactly the comfort this card must not hand out.
 */
export function inspectionNotes(p: DecisionPayload): InspectionNote[] {
  const notes: InspectionNote[] = [];
  const out = p.inspections?.egress;
  if (out) {
    notes.push(
      out.risk === 'none'
        ? {
            tone: 'clear',
            text: 'The outgoing text was scanned for passwords and keys. None were found.',
          }
        : {
            tone: 'flag',
            text: `The outgoing text looks like it contains: ${words(out.labels) || 'a secret'} (${found(out.findings)}).`,
          },
    );
  }
  const inbound = p.inspections?.inbound;
  if (inbound) {
    notes.push(
      inbound.risk === 'none'
        ? {
            tone: 'clear',
            text: 'The material behind this request was screened. Nothing in it tried to steer the agent.',
          }
        : {
            tone: 'flag',
            text: `The material behind this request contains text that tries to steer an agent: ${words(inbound.signals) || 'unnamed pattern'} (${found(inbound.findings)}).`,
          },
    );
  }
  return notes;
}
