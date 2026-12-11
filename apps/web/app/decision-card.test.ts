import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DecisionEvent } from '@playroom/shared';
import { DecisionCard } from './DecisionCard';
import type { Principal, RosterMember } from './roster';

// ═══ A SIGNED CARD READS AS FINISHED ═══
//
// An approved card went on saying "Needs a signature from Prince" directly above "Approved by
// Prince", and the row beneath it kept asking for the signature. Nothing was wrong in the record;
// the screen simply never stopped asking. These tests pin the words at each stage.

const event = (requestedBy: string) =>
  DecisionEvent.parse({
    type: 'event',
    seq: 1,
    room_id: 'r',
    ts: '2026-12-11T12:00:00.000Z',
    actor_id: 'claude-code',
    event_type: 'decision',
    payload: {
      decision_id: 'dec_1',
      subject: 'claude-code',
      requested_by: requestedBy,
      subject_basis: requestedBy === 'claude-code' ? 'self' : 'delegated_task',
      principal: 'principal:prince',
      action: 'pr.merge',
      resource: 'repo:playroom#128',
      arguments_hash: `sha256:${'0'.repeat(64)}`,
      decision: 'CO_SIGN',
      reason_code: 'PROTECTED_ACTION',
      required_signer: 'principal:prince',
      effective_badge_hash: `sha256:${'1'.repeat(64)}`,
      policy_version: 'playroom-policy/1.0',
    },
  });

const member = (id: string, name: string, kind: 'human' | 'agent'): RosterMember =>
  ({
    id,
    kind,
    display_name: name,
    principal: 'principal:prince',
    principal_name: kind === 'agent' ? 'Prince' : '',
    ordinal: 1,
    scope: null,
    protected_actions: null,
    interrupt_limit: null,
    badge_hash: null,
    expires_at: null,
  }) as unknown as RosterMember;

const roster = [member('prince', 'Prince', 'human'), member('claude-code', 'Claude Code', 'agent')];
const principals: Principal[] = [{ id: 'principal:prince', display_name: 'Prince', accent: 1 }];

const card = (
  requestedBy: string,
  resolution: 'APPROVED' | 'DENIED' | null,
  viewer: string | null = 'prince',
): string =>
  renderToStaticMarkup(
    createElement(DecisionCard, {
      event: event(requestedBy),
      resolution,
      signedBy: resolution ? 'prince' : null,
      roster,
      principals,
      viewer,
      onSign: () => undefined,
    }),
  );

describe('the approval card at each stage', () => {
  it('asks for the signature while the question is open', () => {
    const html = card('claude-code', null);
    expect(html).toContain('Needs a signature from <strong>Prince</strong>');
    expect(html).toContain('Approve once');
  });

  it('stops asking once it is approved, and says who approved', () => {
    const html = card('claude-code', 'APPROVED');
    expect(html).not.toContain('Needs a signature');
    expect(html).not.toContain('Approve once');
    expect(html).toContain('Approved');
    expect(html).toContain('by Prince');
  });

  it('stops asking once it is denied', () => {
    const html = card('claude-code', 'DENIED');
    expect(html).not.toContain('Needs a signature');
    expect(html).toContain('Denied');
  });

  it('names an agent once when it asks under its own badge', () => {
    const own = card('claude-code', null);
    expect(own).toContain('under its own badge.');
    expect(own.match(/Claude Code/g) ?? []).toHaveLength(1);
    // Someone asking on an agent's behalf still names both.
    const delegated = card('prince', null);
    expect(delegated).not.toContain('its own badge');
    expect(delegated).toContain('Claude Code');
  });
});

describe('the row under a signed card', () => {
  const room = readFileSync(resolve(__dirname, 'r/[id]/Room.tsx'), 'utf8');
  const chip = readFileSync(resolve(__dirname, 'InterruptChip.tsx'), 'utf8');

  it('is settled by the decision it was about', () => {
    const resolved = room.slice(room.indexOf("ev.event_type === 'decision.resolved'"));
    expect(resolved.slice(0, resolved.indexOf('} else if'))).toContain('claim.answered =');
  });

  it('says it was answered and can no longer be lowered', () => {
    expect(chip).toContain("APPROVED: 'answered · approved'");
    expect(chip).toContain('interrupt.answered === null');
  });

  it('gives every decision card an address Home can link to', () => {
    expect(room).toContain('id={`decision-${it.view.event.payload.decision_id}`}');
    const home = readFileSync(resolve(__dirname, 'home/HomeView.tsx'), 'utf8');
    expect(home).toContain('#decision-${item.decision_id}');
  });
});
