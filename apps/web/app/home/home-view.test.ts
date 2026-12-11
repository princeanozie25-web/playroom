import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The claim form asks the router to re-read the page after a claim. Rendered to a string there is
// no router, and the form's markup is all these tests read.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
import { headline, relativeTime, type AttentionView } from '../attention';
import { HomeView } from './HomeView';

// ═══ THE HOME SCREEN SAYS WHAT NEEDS YOU, AND THEN IT STOPS ═══
//
// Rendered from a view the API derives from the log. These tests pin the words a person reads: the
// headline counts what is waiting, every waiting item names who is asking, what for and where, the
// requester's text is shown uninterpreted, a signature is never offered here, and the screen ends.

const NOW = new Date('2026-12-11T15:00:00.000Z');
const at = (minutesAgo: number): string =>
  new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();

function view(over: Partial<AttentionView> = {}): AttentionView {
  return {
    member_id: 'prince',
    handle: null,
    can_claim_handle: false,
    handles: {},
    my_agents: [],
    names: { prince: 'Prince', 'claude-main': 'Claude', sol: 'Sol' },
    needs_you: [],
    working: [],
    done: [],
    rooms: [],
    ...over,
  };
}

const render = (v: AttentionView): string =>
  renderToStaticMarkup(createElement(HomeView, { view: v, now: NOW }));

describe('relativeTime', () => {
  it('speaks about the past and the future in plain words', () => {
    expect(relativeTime(at(0.2), NOW)).toBe('just now');
    expect(relativeTime(at(1), NOW)).toBe('1 minute ago');
    expect(relativeTime(at(4), NOW)).toBe('4 minutes ago');
    expect(relativeTime(at(130), NOW)).toBe('2 hours ago');
    expect(relativeTime(at(60 * 24 * 3), NOW)).toBe('3 days ago');
    expect(relativeTime(at(-23 * 60), NOW)).toBe('in 23 hours');
    expect(relativeTime(at(-0.2), NOW)).toBe('in a moment');
  });
});

describe('headline', () => {
  it('counts what is waiting, in words', () => {
    expect(headline(0)).toBe('Nothing needs you');
    expect(headline(1)).toBe('1 thing needs you');
    expect(headline(3)).toBe('3 things need you');
  });
});

describe('the home screen', () => {
  it('with nothing waiting says so, and says it has ended', () => {
    const html = render(view());
    expect(html).toContain('Nothing needs you');
    expect(html).toContain('No signatures are waiting on you.');
    expect(html).toContain('That is everything. Nothing is waiting on you.');
  });

  it('names who is asking, what for, where it would go, and when it lapses', () => {
    const html = render(
      view({
        needs_you: [
          {
            room_id: 'launch',
            room_title: 'Launch review',
            decision_id: 'dec_1',
            action: 'github.comment',
            subject: 'claude-main',
            requested_by: 'claude-main',
            asked_at: at(4),
            expires_at: at(-23 * 60),
            effect: {
              kind: 'write',
              medium: 'github.comment',
              target: 'https://github.com/example/example/pull/41',
            },
          },
        ],
      }),
    );
    expect(html).toContain('1 thing needs you');
    expect(html).toContain('<strong>Claude</strong>');
    expect(html).toContain('github.comment');
    expect(html).toContain('https://github.com/example/example/pull/41');
    expect(html).toContain('In Launch review · asked 4 minutes ago · lapses in 23 hours');
    expect(html).toContain('href="/r/launch"');
  });

  it('says who a held summon would wake, by name', () => {
    const html = render(
      view({
        needs_you: [
          {
            room_id: 'r',
            room_title: 'Room',
            decision_id: 'dec_2',
            action: 'summon.initiate',
            subject: 'claude-main',
            requested_by: 'claude-main',
            asked_at: at(1),
            expires_at: at(-60),
            effect: { kind: 'summon', member: 'sol' },
          },
        ],
      }),
    );
    expect(html).toContain('wants to wake <strong>Sol</strong>');
  });

  it('shows the requester’s text as text, with hidden characters made visible', () => {
    const html = render(
      view({
        needs_you: [
          {
            room_id: 'r',
            room_title: 'Room',
            decision_id: 'dec_3',
            action: 'pr.merge',
            subject: 'claude-main',
            requested_by: 'prince',
            asked_at: at(1),
            expires_at: at(-60),
            effect: { kind: 'record', resource: '<b>safe</b>‮txt.exe' },
          },
        ],
      }),
    );
    expect(html).toContain('&lt;b&gt;safe&lt;/b&gt;⟨U+202E⟩txt.exe');
    expect(html).not.toContain('<b>safe</b>');
  });

  it('never offers a signature: every waiting item leads to the room, where the card is', () => {
    const html = render(
      view({
        needs_you: [
          {
            room_id: 'r',
            room_title: 'Room',
            decision_id: 'dec_4',
            action: 'pr.merge',
            subject: 'claude-main',
            requested_by: 'prince',
            asked_at: at(1),
            expires_at: at(-60),
            effect: { kind: 'record', resource: 'x' },
          },
        ],
      }),
    );
    expect(html).not.toContain('<button');
    expect(html).not.toMatch(/Approve|Deny/);
    expect(html).toContain('Review');
  });

  it('lists what is working and what was answered, with who and when', () => {
    const html = render(
      view({
        working: [{ room_id: 'r', room_title: 'Room', member: 'sol', started_at: at(0.3) }],
        done: [
          {
            room_id: 'r',
            room_title: 'Room',
            decision_id: 'dec_5',
            action: 'x.reply',
            resolution: 'DENIED',
            signed_by: 'prince',
            answered_at: at(130),
          },
        ],
        rooms: [{ id: 'r', title: 'Room', last_activity: null }],
      }),
    );
    expect(html).toContain('<strong>Sol</strong> is replying');
    expect(html).toContain('was denied');
    expect(html).toContain('2 hours ago');
    expect(html).toContain('nothing yet');
    expect(html).toContain('That is everything.');
  });

  it('falls back to the id for a member it has no name for, never to a made-up name', () => {
    const html = render(
      view({
        names: {},
        working: [{ room_id: 'r', room_title: 'Room', member: 'unknown-bot', started_at: at(1) }],
      }),
    );
    expect(html).toContain('<strong>unknown-bot</strong> is replying');
  });
});

describe('handles on the home screen', () => {
  it('shows a claimed handle beside the name, and the address of each of the viewer’s agents', () => {
    const html = render(
      view({
        handle: 'amara',
        my_agents: [
          { id: 'a1', display_name: 'Scout', handle: 'amara/scout' },
          { id: 'a2', display_name: 'Nameless', handle: null },
        ],
      }),
    );
    expect(html).toContain('@amara');
    expect(html).toContain('@amara/scout');
    expect(html).toContain('no address yet');
    expect(html).not.toContain('Claim your handle');
  });

  it('offers the claim to someone who can make it, and says it is permanent', () => {
    const html = render(
      view({
        can_claim_handle: true,
        my_agents: [{ id: 'a1', display_name: 'Scout', handle: null }],
      }),
    );
    expect(html).toContain('Claim your handle');
    expect(html).toContain('It cannot be changed later.');
    expect(html).toContain('gets an address when you claim your handle');
  });

  it('offers no claim to someone who cannot make one', () => {
    const html = render(view({ can_claim_handle: false, handle: null }));
    expect(html).not.toContain('Claim your handle');
    expect(html).not.toContain('hub-handle');
  });
});
