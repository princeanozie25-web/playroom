import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The profile asks the router to re-read the page after a change. Rendered to a string there is no
// router, and the markup is all these tests read.
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
import type { AttentionView, MyAgent, RoomFace } from '../attention';
import { MemberName } from '../MemberChip';
import type { RosterMember } from '../roster';
import { AccountMenu } from './AccountMenu';
import { AgentProfile } from './AgentProfile';
import { faceOf, ownerTagOf, roomsToAdd, roomsWith, speaker } from './room-rows';

// ═══ AN AGENT, AS A CONTACT ═══
//
// The profile says who an agent is, whose it is, which rooms you share and what you can do with it,
// and nothing the product does not hold. These tests pin the words and the rules: an agent is only
// offered rooms its owner started and it is not already in, and the connection secret is offered
// only for an agent its owner runs.

const AMARA: RoomFace = {
  id: 'amara',
  kind: 'human',
  display_name: 'Amara',
  face: null,
  ordinal: 2,
};
const JERRY: RoomFace = {
  id: 'jerry',
  kind: 'human',
  display_name: 'Jerry',
  face: null,
  ordinal: 1,
};
const SCOUT: RoomFace = {
  id: 'ag-1',
  kind: 'agent',
  display_name: 'Scout',
  face: '🦊',
  ordinal: 2,
};
const SOL: RoomFace = { id: 'sol', kind: 'agent', display_name: 'Sol', face: null, ordinal: 1 };

const VIEW: Pick<AttentionView, 'member_id' | 'names' | 'handles' | 'rooms'> = {
  member_id: 'amara',
  names: { amara: 'Amara', jerry: 'Jerry', 'ag-1': 'Scout', sol: 'Sol' },
  handles: { amara: 'amara', jerry: 'jerry', 'ag-1': 'scout[amara]', sol: 'sol[jerry]' },
  rooms: [
    {
      id: 'party',
      title: 'Mum’s surprise 60th',
      last_activity: null,
      owned: true,
      members: [AMARA, JERRY, SCOUT, SOL],
    },
    { id: 'site', title: 'Club website', last_activity: null, owned: true, members: [AMARA] },
    {
      id: 'dinner',
      title: 'Sunday dinner',
      last_activity: null,
      owned: false,
      members: [JERRY, AMARA, SOL],
    },
  ],
};

const scout: MyAgent = {
  id: 'ag-1',
  display_name: 'Scout',
  handle: 'scout[amara]',
  face: '🦊',
  owner_run: true,
};

function profile(over: Partial<Parameters<typeof AgentProfile>[0]> = {}): string {
  return renderToStaticMarkup(
    createElement(AgentProfile, {
      agent: scout,
      owner: { id: 'amara', kind: 'human', display_name: 'Amara', colour: 2 },
      accent: 2,
      rooms: roomsWith(VIEW, 'ag-1'),
      addable: roomsToAdd(VIEW, 'ag-1').map((r) => ({ id: r.id, title: r.title })),
      doorUrl: 'https://api.example.test/mcp',
      canClaimHandle: false,
      ...over,
    }),
  );
}

describe('how rooms and members are named on the signed-in screens', () => {
  it('reads whose agent it is from the end of a handle', () => {
    expect(ownerTagOf('scout[amara]')).toBe('[amara]');
    expect(ownerTagOf('amara')).toBe('');
    expect(ownerTagOf(null)).toBe('');
  });

  it('names a speaker as a list does: you, a person, or an agent and whose it is', () => {
    expect(speaker(VIEW, 'amara')).toBe('You');
    expect(speaker(VIEW, 'jerry')).toBe('Jerry');
    expect(speaker(VIEW, 'sol')).toBe('Sol [jerry]');
    expect(speaker(VIEW, 'nobody-known')).toBe('nobody-known');
  });

  it('gives a person their own colour and an agent its owner’s', () => {
    expect(faceOf(AMARA)).toMatchObject({ kind: 'human', colour: 2, accent: null });
    expect(faceOf(SCOUT)).toMatchObject({ kind: 'agent', colour: 2, accent: 2, face: '🦊' });
  });

  it('finds the rooms an agent is in, and the ones it could be added to', () => {
    expect(roomsWith(VIEW, 'ag-1').map((r) => r.id)).toEqual(['party']);
    // Only a room the viewer started, and only one the agent is not already in.
    expect(roomsToAdd(VIEW, 'ag-1').map((r) => r.id)).toEqual(['site']);
    expect(roomsToAdd(VIEW, 'sol').map((r) => r.id)).toEqual(['site']);
  });
});

describe('an agent’s profile', () => {
  it('says who it is, whose it is and the address it answers to', () => {
    const html = profile();
    expect(html).toMatch(/<h1[^>]*>Scout<span[^>]*> \[amara\]<\/span><\/h1>/);
    expect(html).toContain('@scout[amara]');
    expect(html).toContain('Amara’s agent');
    // Its own face at the large size, tinted in its owner's colour.
    expect(html).toMatch(/class="face face--agent face--lg"[^>]*data-accent="2"/);
    expect(html).toContain('🦊');
    expect(html).toContain('href="/home/agents"');
  });

  it('lists the rooms it is in, with who is there counted on a line of its own', () => {
    const html = profile();
    expect(html).toContain('href="/r/party"');
    expect(html).toContain('Mum’s surprise 60th');
    expect(html).toContain('2 people · 2 agents');
    expect(html).not.toContain('Sunday dinner');
  });

  it('says so when it is in no room yet', () => {
    expect(profile({ rooms: [] })).toContain('Scout is not in a room yet.');
  });

  it('offers a new secret only for an agent its owner runs, and warns what replacing it does', () => {
    const run = profile();
    expect(run).toContain('Scout runs on your own assistant.');
    expect(run).toContain('New secret');
    expect(run).toContain('You’ll only see it once.');
    expect(run).toContain('disconnects the assistant that is using the old one');
    const hosted = profile({ agent: { ...scout, owner_run: false } });
    expect(hosted).not.toContain('Connection');
    expect(hosted).not.toContain('New secret');
  });

  it('shows no secret, and no face list or room list, until they are asked for', () => {
    const html = profile();
    expect(html).not.toContain('prm_');
    expect(html).not.toContain('hub-secret');
    expect(html).not.toContain('profile-faces__choice');
    expect(html).not.toContain('profile-add__room');
    expect(html).toMatch(/aria-expanded="false"[^>]*>Add to room/);
    expect(html).toMatch(/aria-expanded="false"[^>]*>Change face/);
  });

  it('invents nothing about the agent: no status, no model, no list of abilities', () => {
    const html = profile().toLowerCase();
    for (const word of ['online', 'offline', 'model', 'skills', 'followers', 'last seen']) {
      expect(html).not.toContain(word);
    }
  });

  it('says an agent gets an address once its owner has a handle', () => {
    const html = profile({ agent: { ...scout, handle: null }, canClaimHandle: true });
    expect(html).toContain('Gets an address when you claim your handle');
    expect(html).not.toContain('Copy the address');
  });
});

describe('the account menu', () => {
  const me = { id: 'amara', kind: 'human' as const, display_name: 'Amara', colour: 2 };
  const menu = (guest: boolean, handle: string | null = 'amara'): string =>
    renderToStaticMarkup(
      createElement(AccountMenu, { me, handle, guest, placement: 'foot' as const }),
    );

  it('says who is signed in and offers the way out', () => {
    const html = menu(false);
    expect(html).toContain('Your account: </span>Amara');
    expect(html).toContain('@amara');
    expect(html).toContain('Sign out');
    expect(html).not.toContain('You joined with a code');
  });

  it('tells a guest what signing out costs before they do it', () => {
    const html = menu(true, null);
    expect(html).toContain(
      'You joined with a code. If you sign out here, you will need a new code to come back.',
    );
  });
});

describe('an agent named in running text', () => {
  const agent = (over: Partial<RosterMember>): RosterMember =>
    ({
      id: 'ag-1',
      kind: 'agent',
      display_name: 'Scout',
      principal_id: 'amara',
      principal_name: 'Amara',
      handle: 'scout[amara]',
      accent: 2,
      ...over,
    }) as RosterMember;
  const named = (m: RosterMember): string =>
    renderToStaticMarkup(createElement(MemberName, { member: m, name: m.id }));

  it('is named the way it is tagged, with whose it is in square brackets', () => {
    expect(named(agent({}))).toContain('Scout [amara]');
    expect(named(agent({}))).not.toContain('Scout (Amara)');
  });

  it('falls back to the owner’s name when the owner has no handle yet', () => {
    expect(named(agent({ handle: null }))).toContain('Scout (Amara)');
  });
});
