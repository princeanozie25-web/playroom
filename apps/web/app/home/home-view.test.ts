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
    can_create_agents: false,
    names: { prince: 'Prince', 'claude-main': 'Claude', sol: 'Sol' },
    needs_you: [],
    working: [],
    done: [],
    rooms: [],
    ...over,
  };
}

const TABS = ['rooms', 'activity', 'agents'] as const;
const tab = (v: AttentionView, which: (typeof TABS)[number]): string =>
  renderToStaticMarkup(
    createElement(HomeView, {
      view: v,
      now: NOW,
      doorUrl: 'https://api.example.test/mcp',
      tab: which,
    }),
  );
/** All three signed-in places, one after another: what the older tests read as one screen. */
const render = (v: AttentionView): string => TABS.map((which) => tab(v, which)).join('');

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
    expect(html).toContain('href="/r/launch#decision-dec_1"');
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
        rooms: [{ id: 'r', title: 'Room', last_activity: null, owned: true }],
      }),
    );
    expect(html).toContain('<strong>Sol</strong> is replying');
    expect(html).toContain('was denied');
    expect(html).toContain('2 hours ago');
    // The room it is replying in says so in place of its last line.
    expect(html).toContain('<b>Sol</b> is replying…');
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
          { id: 'a1', display_name: 'Scout', handle: 'scout[amara]', owner_run: true },
          { id: 'a2', display_name: 'Nameless', handle: null, owner_run: true },
        ],
      }),
    );
    expect(html).toContain('@amara');
    expect(html).toContain('@scout[amara]');
    expect(html).toContain('no address yet');
    expect(html).not.toContain('Claim your handle');
  });

  it('offers the claim to someone who can make it, and says it is permanent', () => {
    const html = render(
      view({
        can_claim_handle: true,
        can_create_agents: true,
        my_agents: [{ id: 'a1', display_name: 'Scout', handle: null, owner_run: true }],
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

describe('your agents on the home screen', () => {
  const agents = [
    { id: 'hosted', display_name: 'Claude', handle: 'claude[amara]', owner_run: false },
    { id: 'ag-1', display_name: 'Scout', handle: 'scout[amara]', owner_run: true },
  ];

  it('lets someone who can create agents make one, and says plainly what it can and cannot do', () => {
    const html = render(view({ can_create_agents: true, handle: 'amara' }));
    expect(html).toContain('Create an agent');
    expect(html).toContain('It runs on your own assistant, not on Playroom.');
    expect(html).toContain('It cannot take actions that need a badge yet.');
  });

  it('offers "add to room" only for rooms the viewer owns, and a new secret only for owner-run agents', () => {
    const html = render(
      view({
        can_create_agents: true,
        my_agents: agents,
        rooms: [
          { id: 'mine', title: 'My room', last_activity: null, owned: true },
          { id: 'theirs', title: 'Their room', last_activity: null, owned: false },
        ],
      }),
    );
    expect(html).toContain('<option value="mine"');
    expect(html).not.toContain('<option value="theirs"');
    // Two agents, one "New secret": the hosted one has no secret to replace.
    expect(html.match(/New secret/g)).toHaveLength(1);
    expect(html.match(/Add to room/g)).toHaveLength(2);
  });

  it('shows no secret until one has just been issued, and never in the page it was rendered from', () => {
    const html = render(view({ can_create_agents: true, my_agents: agents }));
    expect(html).not.toContain('prm_');
    expect(html).not.toContain('hub-secret');
  });

  it('shows someone who cannot create agents their agents, and no controls', () => {
    const html = render(view({ can_create_agents: false, my_agents: agents }));
    expect(html).toContain('@scout[amara]');
    expect(html).not.toContain('Create an agent');
    expect(html).not.toContain('<button');
  });
});

describe('rooms, as a list of conversations', () => {
  const me = {
    id: 'prince',
    kind: 'human' as const,
    display_name: 'Prince',
    face: null,
    ordinal: 0,
  };
  const jerry = {
    id: 'jerry',
    kind: 'human' as const,
    display_name: 'Jerry',
    face: null,
    ordinal: 1,
  };
  const solFace = {
    id: 'sol',
    kind: 'agent' as const,
    display_name: 'Sol',
    face: null,
    ordinal: 1,
  };
  const room = (
    over: Partial<AttentionView['rooms'][number]> = {},
  ): AttentionView['rooms'][number] => ({
    id: 'mums-60th',
    title: 'Mum’s surprise 60th',
    last_activity: '2026-12-11T14:00:00.000Z',
    owned: true,
    members: [me, jerry, solFace],
    last: {
      seq: 9,
      author: 'jerry',
      text: 'She’s ordered six bags of compost.',
      at: '2026-12-11T14:00:00.000Z',
    },
    unread: false,
    ...over,
  });
  const names = { prince: 'Prince', jerry: 'Jerry', sol: 'Sol' };

  it('shows who is in the room, the last thing said and by whom, and leads to the room', () => {
    const html = tab(view({ names, rooms: [room()] }), 'rooms');
    expect(html).toContain('href="/r/mums-60th"');
    expect(html).toContain('<b>Jerry:</b> She’s ordered six bags of compost.');
    // A person in their colour, an agent as the robot in its owner's.
    expect(html).toContain('face--human');
    expect(html).toContain('face--agent');
    expect(html).toContain('🤖');
    expect(html).not.toContain('rooms-row__dot');
    expect(html).not.toContain('Needs your signature');
  });

  it('says "You" for the viewer’s own words and names an agent with whose it is', () => {
    const mine = tab(
      view({
        names,
        rooms: [room({ last: { seq: 1, author: 'prince', text: 'ok', at: NOW.toISOString() } })],
      }),
      'rooms',
    );
    expect(mine).toContain('<b>You:</b> ok');
    const agent = tab(
      view({
        names,
        handles: { sol: 'sol[jerry]' },
        rooms: [room({ last: { seq: 1, author: 'sol', text: 'Done.', at: NOW.toISOString() } })],
      }),
      'rooms',
    );
    expect(agent).toContain('<b>Sol [jerry]:</b> Done.');
  });

  it('marks a room with something new by a dot that a screen reader can hear, never a number', () => {
    const html = tab(view({ names, rooms: [room({ unread: true })] }), 'rooms');
    expect(html).toContain('data-unread');
    expect(html).toContain('New since you last looked');
    expect(html).not.toMatch(/rooms-row__dot[^<]*<[^>]*>\d/);
  });

  it('says an agent is replying in place of the last line while it is', () => {
    const html = tab(
      view({
        names,
        handles: { sol: 'sol[jerry]' },
        rooms: [room()],
        working: [
          { room_id: 'mums-60th', room_title: 'x', member: 'sol', started_at: NOW.toISOString() },
        ],
      }),
      'rooms',
    );
    expect(html).toContain('<b>Sol [jerry]</b> is replying…');
    expect(html).not.toContain('six bags of compost');
  });

  it('puts a signature only you can give on the room it belongs to, with the way to the card', () => {
    const base = view({ names });
    const ask = {
      room_id: 'mums-60th',
      room_title: 'Mum’s surprise 60th',
      decision_id: 'dec-1',
      action: 'email.send',
      subject: 'sol',
      requested_by: 'sol',
      asked_at: NOW.toISOString(),
      expires_at: NOW.toISOString(),
      effect: { kind: 'record' as const, resource: 'x' },
    };
    const html = tab(
      { ...base, rooms: [room(), room({ id: 'other', title: 'Other' })], needs_you: [ask] },
      'rooms',
    );
    expect(html.match(/Needs your signature/g)).toHaveLength(1);
    expect(html).toContain('href="/r/mums-60th#decision-dec-1"');
  });

  it('shows the requester’s text as text in the last line too', () => {
    const html = tab(
      view({
        names,
        rooms: [
          room({
            last: { seq: 2, author: 'jerry', text: '<img src=x onerror=1>', at: NOW.toISOString() },
          }),
        ],
      }),
      'rooms',
    );
    expect(html).not.toContain('<img');
  });

  it('keeps each place to itself: rooms on Rooms, what is waiting on Activity, agents on Agents', () => {
    const v = view({ names, rooms: [room()], can_create_agents: true });
    expect(tab(v, 'rooms')).not.toContain('Needs you');
    expect(tab(v, 'rooms')).not.toContain('Create an agent');
    expect(tab(v, 'activity')).toContain('Needs you');
    expect(tab(v, 'activity')).not.toContain('rooms-row');
    expect(tab(v, 'agents')).toContain('Create an agent');
    expect(tab(v, 'agents')).not.toContain('Needs you');
  });
});
