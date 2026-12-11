import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DecisionEvent } from '@playroom/shared';
import { DecisionCard } from './DecisionCard';
import { decisionEffect, inspectionNotes, visibleText } from './decision-view';
import type { Principal, RosterMember } from './roster';

// ═══ THE SIGNER SEES WHAT THEY ARE SIGNING ═══
//
// The card showed the action's name and two buttons. Everything else a person would need — where
// it goes, what it says, who it wakes, what the scans found — was in the event and off the screen.
// These tests pin the opposite: every part of a held action reaches the rendered card, in the
// requester's exact words, and the card never claims a scan the event does not record.

function decision(extra: Record<string, unknown> = {}): DecisionEvent {
  return DecisionEvent.parse({
    type: 'event',
    seq: 1,
    room_id: 'r',
    ts: '2026-12-11T10:00:00.000Z',
    actor_id: 'claude-main',
    event_type: 'decision',
    payload: {
      decision_id: 'dec_1',
      subject: 'claude-main',
      requested_by: 'prince',
      subject_basis: 'self',
      principal: 'principal:prince',
      action: 'pr.merge',
      resource: 'repo:example/example#pr-41',
      arguments_hash: 'sha256:00',
      decision: 'CO_SIGN',
      reason_code: 'PROTECTED_ACTION',
      required_signer: 'principal:prince',
      effective_badge_hash: 'sha256:11',
      policy_version: 'playroom-policy/1.0',
      ...extra,
    },
  });
}

const member = (over: Partial<RosterMember>): RosterMember => ({
  id: 'x',
  kind: 'agent',
  display_name: 'X',
  principal: 'principal:prince',
  scope: null,
  protected_actions: null,
  principal_name: null,
  accent: null,
  co_sign: null,
  limits: null,
  policy_version: null,
  expires: null,
  badge_hash: null,
  ...over,
});

const ROSTER: RosterMember[] = [
  member({ id: 'prince', kind: 'human', display_name: 'Prince' }),
  member({ id: 'claude-main', display_name: 'Claude' }),
  member({ id: 'sol', display_name: 'Sol', principal: 'principal:jerry' }),
];
const PRINCIPALS: Principal[] = [
  { id: 'principal:prince', display_name: 'Prince', accent: 0 },
  { id: 'principal:jerry', display_name: 'Jerry', accent: 1 },
];

function render(
  event: DecisionEvent,
  viewer = 'prince',
  resolution: 'APPROVED' | 'DENIED' | null = null,
) {
  return renderToStaticMarkup(
    createElement(DecisionCard, {
      event,
      resolution,
      signedBy: resolution ? 'prince' : null,
      roster: ROSTER,
      principals: PRINCIPALS,
      viewer,
    }),
  );
}

const WRITE = {
  action: 'github.comment',
  pending_action: {
    kind: 'write.perform',
    medium: 'github.comment',
    target: 'https://github.com/example/example/pull/41',
    body: 'First line.\nSecond line with <b>markup</b>.',
    body_hash: 'sha256:22',
  },
};

describe('visibleText', () => {
  it('keeps ordinary text, newlines and tabs exactly', () => {
    expect(visibleText('a\tb\nc — é 日本')).toBe('a\tb\nc — é 日本');
  });

  it('prints direction overrides and zero-width marks instead of obeying them', () => {
    expect(visibleText('safe‮txt.exe')).toBe('safe⟨U+202E⟩txt.exe');
    expect(visibleText('pay​pal')).toBe('pay⟨U+200B⟩pal');
    expect(visibleText('a\u0000b\u001Bc')).toBe('a⟨U+0000⟩b⟨U+001B⟩c');
  });

  it('turns every kind of line ending into one newline', () => {
    expect(visibleText('a\r\nb\rc')).toBe('a\nb\nc');
  });
});

describe('decisionEffect', () => {
  it('a held write is a write: medium, destination and the exact body', () => {
    expect(decisionEffect(decision(WRITE).payload)).toEqual({
      kind: 'write',
      medium: 'github.comment',
      target: 'https://github.com/example/example/pull/41',
      body: 'First line.\nSecond line with <b>markup</b>.',
    });
  });

  it('a held summon names who it wakes and what for', () => {
    const p = decision({
      action: 'summon.initiate',
      pending_action: {
        kind: 'summon.initiate',
        member: 'sol',
        cause_seq: 1,
        intent: 'Check the failing test.',
        root_actor: 'prince',
        root_is_human: true,
        depth: 1,
      },
    }).payload;
    expect(decisionEffect(p)).toEqual({
      kind: 'summon',
      member: 'sol',
      intent: 'Check the failing test.',
    });
  });

  it('an action with nothing wired to run it only records the signature', () => {
    expect(decisionEffect(decision().payload)).toEqual({ kind: 'record' });
  });
});

describe('inspectionNotes', () => {
  it('says nothing when no scan was recorded', () => {
    expect(inspectionNotes(decision().payload)).toEqual([]);
  });

  it('reports a clean scan as clean and a finding as a flag, by name and count', () => {
    const notes = inspectionNotes(
      decision({
        inspections: {
          egress: { risk: 'critical', labels: ['GitHub token', 'canary token'], findings: 2 },
          inbound: { risk: 'none', signals: [], findings: 0 },
        },
      }).payload,
    );
    expect(notes.map((n) => n.tone)).toEqual(['flag', 'clear']);
    expect(notes[0].text).toContain('GitHub token, canary token');
    expect(notes[0].text).toContain('2 found');
  });

  it('names what steering text was seen, in words', () => {
    const [note] = inspectionNotes(
      decision({
        inspections: {
          inbound: { risk: 'elevated', signals: ['instruction_override'], findings: 1 },
        },
      }).payload,
    );
    expect(note.tone).toBe('flag');
    expect(note.text).toContain('instruction override');
    expect(note.text).toContain('1 found');
  });
});

describe('the rendered card', () => {
  it('shows a held write in full: destination and every character of the body, as text', () => {
    const html = render(decision(WRITE));
    expect(html).toContain('https://github.com/example/example/pull/41');
    expect(html).toContain('First line.\nSecond line with &lt;b&gt;markup&lt;/b&gt;.');
    // Supplied markup is text, never elements.
    expect(html).not.toContain('<b>markup</b>');
    expect(html).toContain('data-pr-effect="write"');
  });

  it('shows who a held summon would wake, whose agent it is, and the task', () => {
    const html = render(
      decision({
        action: 'summon.initiate',
        pending_action: {
          kind: 'summon.initiate',
          member: 'sol',
          cause_seq: 1,
          intent: 'Check the failing test.',
          root_actor: 'prince',
          root_is_human: true,
          depth: 1,
        },
      }),
    );
    expect(html).toContain('Sol');
    expect(html).toContain('Jerry’s agent');
    expect(html).toContain('Check the failing test.');
  });

  it('shows what a plain decision is about, and says that approving runs nothing', () => {
    const html = render(decision());
    expect(html).toContain('repo:example/example#pr-41');
    expect(html).toContain('nothing is sent or run');
  });

  it('prints a hidden direction override in supplied text instead of obeying it', () => {
    const html = render(decision({ resource: 'safe‮txt.exe' }));
    expect(html).toContain('safe⟨U+202E⟩txt.exe');
    expect(html).not.toContain('‮');
  });

  it('claims no scan when none was recorded, and flags one that found something', () => {
    expect(render(decision(WRITE))).not.toContain('decision-checks');
    const flagged = render(
      decision({
        ...WRITE,
        inspections: { egress: { risk: 'elevated', labels: ['GitHub token'], findings: 1 } },
      }),
    );
    expect(flagged).toContain('GitHub token');
    expect(flagged).toContain('data-pr-tone="flag"');
    expect(flagged).toContain('does not block it');
  });

  it('offers the buttons only to the required signer, and tells them the signature is single-use', () => {
    const signer = render(decision(WRITE), 'prince');
    expect(signer).toContain('Approve once');
    expect(signer).toContain('Deny');
    expect(signer).toContain('cannot be reused');

    const agent = render(decision(WRITE), 'claude-main');
    expect(agent).not.toContain('<button');
    expect(agent).not.toContain('cannot be reused');
    // Everyone in the room still sees what is being asked for.
    expect(agent).toContain('https://github.com/example/example/pull/41');
  });

  it('an answered decision keeps its content on screen and offers no buttons', () => {
    const html = render(decision(WRITE), 'prince', 'DENIED');
    expect(html).not.toContain('<button');
    expect(html).toContain('Denied');
    expect(html).toContain('First line.');
    // The sentence about the effect is true at this stage too.
    expect(html).toContain('nothing was sent');
    expect(html).not.toContain('If you approve');
  });
});
