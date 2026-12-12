import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AGENT_FACES,
  AGENT_FACE_NAMES,
  DEFAULT_AGENT_FACE,
  agentFace,
  isAgentFace,
} from '@playroom/shared';
import { Face } from './Face';
import { MemberChip } from './MemberChip';
import {
  faceMark,
  initials,
  insertTag,
  ownerLine,
  ownerTag,
  peopleLine,
  tagFor,
  tagMatches,
  tagQueryAt,
} from './room-people';
import type { RosterMember } from './roster';

// ═══ THE ROOM OPENS ON WHO IS HERE ═══
//
// The room used to open on what each agent was allowed to do. These tests hold the pieces that
// replaced that: a face for every member, the line that says whose agent someone is, the count in
// the header, and the list that answers `@`. They also hold the room to the structure that keeps
// the conversation first.

const member = (over: Partial<RosterMember> & Pick<RosterMember, 'id' | 'kind'>): RosterMember => ({
  display_name: over.id,
  principal: 'principal:amara',
  principal_name: over.kind === 'agent' ? 'Amara' : null,
  accent: over.kind === 'agent' ? 1 : null,
  handle: null,
  scope: null,
  protected_actions: null,
  co_sign: null,
  limits: null,
  policy_version: null,
  expires: null,
  badge_hash: null,
  ...over,
});

const amara = member({ id: 'amara', kind: 'human', display_name: 'Amara', handle: 'amara' });
const jerry = member({ id: 'jerry', kind: 'human', display_name: 'Jerry' });
const scout = member({
  id: 'ag-1',
  kind: 'agent',
  display_name: 'Scout',
  handle: 'scout[amara]',
  badge_hash: 'sha256:x',
});
const claudeA = member({ id: 'claude-main', kind: 'agent', display_name: 'Claude' });
const claudeB = member({
  id: 'ag-2',
  kind: 'agent',
  display_name: 'Claude',
  principal_name: 'James',
  accent: 2,
});
const roster = [amara, jerry, scout, claudeA, claudeB];

describe('a face', () => {
  it('takes one or two letters from the name', () => {
    expect(initials('Sam')).toBe('Sa');
    // Two members who share a first letter still get different faces.
    expect(initials('Sol')).not.toBe(initials('Sam'));
    expect(initials('Claude Code')).toBe('CC');
    expect(initials('  release-notes bot ')).toBe('RB');
    expect(initials('Élodie')).toBe('Él');
    expect(initials('···')).toBe('?');
  });

  it('gives an agent a mark that depends only on its id', () => {
    expect(faceMark('ag-1')).toBe(faceMark('ag-1'));
    expect([0, 1, 2, 3]).toContain(faceMark('claude-main'));
    const marks = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(faceMark));
    expect(marks.size).toBeGreaterThan(1);
  });

  it('tells a person from an agent by SHAPE, and shows a badge only where one is held', () => {
    const person = renderToStaticMarkup(createElement(Face, { member: amara, name: 'amara' }));
    const agent = renderToStaticMarkup(createElement(Face, { member: scout, name: 'ag-1' }));
    const plain = renderToStaticMarkup(createElement(Face, { member: claudeA, name: 'x' }));
    expect(person).toContain('face--human');
    expect(person).not.toContain('data-accent');
    expect(agent).toContain('face--agent');
    expect(agent).toContain('data-accent="1"');
    expect(agent).toContain('data-face-badged');
    expect(plain).not.toContain('data-face-badged');
    // Decorative: the name beside it is the label.
    expect(agent).toContain('aria-hidden="true"');
    const css = readFileSync(resolve(__dirname, 'globals.css'), 'utf8');
    expect(css).toMatch(/\.face--human \{[^}]*border-radius: 50%/);
    expect(css).toMatch(/\.face--agent \{[^}]*border-radius: 9px/);
  });

  it('draws an agent as the robot until its owner chooses another face, and a person as letters', () => {
    const draw = (m: RosterMember): string =>
      renderToStaticMarkup(createElement(Face, { member: m, name: m.id }));
    // Nobody chose: the robot. No letters, so "Scout" is not also spelled on its face.
    expect(draw(scout)).toContain(`<span class="face__pic">${DEFAULT_AGENT_FACE}</span>`);
    expect(draw(scout)).not.toContain('>Sc<');
    expect(draw(claudeA)).toContain(DEFAULT_AGENT_FACE);
    // Its owner chose: that face, and not the robot.
    const fox = draw({ ...scout, face: AGENT_FACES[1] });
    expect(fox).toContain(`<span class="face__pic">${AGENT_FACES[1]}</span>`);
    expect(fox).not.toContain(DEFAULT_AGENT_FACE);
    // Anything that is not on the list is drawn as the robot, never as itself.
    expect(draw({ ...scout, face: '<b>x</b>' })).toContain(DEFAULT_AGENT_FACE);
    expect(draw({ ...scout, face: '<b>x</b>' })).not.toContain('<b>');
    // A person keeps their letters whatever the record says.
    const person = draw({ ...amara, face: AGENT_FACES[1] });
    expect(person).toContain('>Am<');
    expect(person).not.toContain(AGENT_FACES[1]);
  });

  it('offers a short list of faces, each one character with a name a screen reader can say', () => {
    expect(AGENT_FACES[0]).toBe(DEFAULT_AGENT_FACE);
    expect(new Set(AGENT_FACES).size).toBe(AGENT_FACES.length);
    const one = new Intl.Segmenter('en', { granularity: 'grapheme' });
    for (const face of AGENT_FACES) {
      expect([...one.segment(face)], face).toHaveLength(1);
      expect(AGENT_FACE_NAMES[face], face).toMatch(/^[A-Z][a-z]+$/);
      expect(isAgentFace(face)).toBe(true);
    }
    for (const no of ['', 'robot', '🤖🤖', null, undefined, 7]) expect(isAgentFace(no)).toBe(false);
    expect(agentFace(null)).toBe(DEFAULT_AGENT_FACE);
    expect(agentFace('nope')).toBe(DEFAULT_AGENT_FACE);
  });

  it('falls back to letters from the id for a member the roster does not know', () => {
    const html = renderToStaticMarkup(createElement(Face, { name: 'ghost' }));
    expect(html).toContain('>Gh<');
    expect(html).toContain('data-pr-kind="unknown"');
  });
});

describe('who someone is', () => {
  it('names an agent first and whose it is second: "Scout [amara]"', () => {
    expect(ownerTag(scout)).toBe('[amara]');
    // No bracket for a person, or for an agent whose owner has not claimed a handle yet.
    expect(ownerTag(amara)).toBe('');
    expect(ownerTag(claudeA)).toBe('');
    // What is read is what is typed: the name, then the same bracket.
    expect(`@${scout.display_name.toLowerCase()}${ownerTag(scout)}`).toBe(tagFor(scout));
  });

  it('says whose agent in words, and a person’s own handle', () => {
    expect(ownerLine(scout)).toBe('Amara’s agent');
    expect(ownerLine(claudeA)).toBe('Amara’s agent');
    expect(ownerLine(amara)).toBe('@amara');
    expect(ownerLine(jerry)).toBe('');
    expect(ownerLine(member({ id: 'x', kind: 'agent', principal_name: 'James' }))).toBe(
      'James’ agent',
    );
  });

  it('counts people and agents in words', () => {
    expect(peopleLine(roster)).toBe('2 people · 3 agents');
    expect(peopleLine([amara, scout])).toBe('1 person · 1 agent');
    expect(peopleLine([amara])).toBe('1 person');
    expect(peopleLine([])).toBe('Nobody here yet');
  });

  it('introduces a member in the roster by name, with the owner on the line beneath', () => {
    const html = renderToStaticMarkup(createElement(MemberChip, { member: scout, name: 'ag-1' }));
    expect(html).toContain('>Scout<');
    expect(html).not.toContain('Scout (Amara)');
    expect(html).toContain('[amara]');
    expect(html).toContain('Amara’s agent');
    expect(html).not.toContain('amara/scout');
    expect(html).toContain('face--agent');
  });
});

describe('tagging', () => {
  it('writes an address that means one member: the handle, else the id, never the name', () => {
    expect(tagFor(scout)).toBe('@scout[amara]');
    expect(tagFor(claudeA)).toBe('@claude-main');
    // Two agents share the name "Claude"; their tags differ.
    expect(tagFor(claudeA)).not.toBe(tagFor(claudeB));
  });

  it('knows when the caret is inside a tag being typed', () => {
    expect(tagQueryAt('@', 1)).toEqual({ start: 0, query: '' });
    expect(tagQueryAt('thanks @sc', 10)).toEqual({ start: 7, query: 'sc' });
    expect(tagQueryAt('see (@scout[am', 14)).toEqual({ start: 5, query: 'scout[am' });
    expect(tagQueryAt('thanks @Sc', 10)?.query).toBe('sc');
    // Not a tag: an address in the middle of a word, plain text, or a finished tag.
    expect(tagQueryAt('mail me at a@b', 14)).toBeNull();
    expect(tagQueryAt('hello', 5)).toBeNull();
    expect(tagQueryAt('@scout hello', 12)).toBeNull();
  });

  it('lists who a typed tag could mean, agents first, never the viewer', () => {
    const all = tagMatches(roster, '', 'amara');
    expect(all.map((m) => m.id)).not.toContain('amara');
    expect(all.slice(0, 3).every((m) => m.kind === 'agent')).toBe(true);
    expect(tagMatches(roster, 'sco', 'amara').map((m) => m.id)).toEqual(['ag-1']);
    expect(
      tagMatches(roster, 'cl', 'amara')
        .map((m) => m.id)
        .sort(),
    ).toEqual(['ag-2', 'claude-main']);
    expect(tagMatches(roster, 'je', 'amara').map((m) => m.id)).toEqual(['jerry']);
    expect(tagMatches(roster, 'zzz', 'amara')).toEqual([]);
    expect(tagMatches(roster, '', null, 2)).toHaveLength(2);
  });

  it('replaces what was typed with the chosen tag and leaves the caret after it', () => {
    expect(insertTag('thanks @sc', 7, 10, '@scout[amara]')).toEqual({
      text: 'thanks @scout[amara] ',
      caret: 21,
    });
    // Text after the caret is kept, without doubling the space.
    expect(insertTag('@sc can you look', 0, 3, '@scout[amara]').text).toBe(
      '@scout[amara] can you look',
    );
  });
});

describe('the room page', () => {
  const room = readFileSync(resolve(__dirname, 'r/[id]/Room.tsx'), 'utf8');
  const page = readFileSync(resolve(__dirname, 'r/[id]/page.tsx'), 'utf8');

  it('is headed by the room’s own name, not its address', () => {
    expect(room).toContain('<h1 className="room-title">{title}</h1>');
    expect(room).not.toContain('className="room-id"');
    expect(page).toContain('loadRoomTitle(id)');
  });

  it('keeps every badge, one tap away, inside the people line', () => {
    const people = room.slice(room.indexOf('<details className="room-people"'));
    const panel = people.slice(0, people.indexOf('</details>'));
    expect(panel).toContain('peopleLine(present)');
    expect(panel).toContain('role="list" aria-label="Room members"');
    expect(panel).toContain('<MemberChip');
    expect(panel).toContain('<PushControl />');
    expect(panel).toContain('HOOK.loopsLink');
  });

  it('draws the connection pill only when there is trouble, and keeps it in the page', () => {
    expect(room).toContain('data-pr-state={conn}');
    const css = readFileSync(resolve(__dirname, 'globals.css'), 'utf8');
    expect(css).toMatch(/\.room-header--bar \.conn-connected \{[^}]*clip-path/);
  });

  it('gives each speaker a face and repeats neither face nor name for the same speaker', () => {
    expect(
      // A new day starts a speaker afresh, even when the same one carries on.
      room.match(
        /className=\{continues\(items, i\) && !days\.has\(i\) \? 'speech is-continued' : 'speech'\}/g,
      ),
    ).toHaveLength(2);
    expect(room).toContain('<Face member={byId.get(it.author)} name={it.author} />');
    expect(room).toContain('<Face member={byId.get(it.adapter_id)} name={it.adapter_id} />');
    expect(room).toContain('is replying…');
    expect(room).not.toContain('working…');
  });

  it('offers a first move that matches who is in the room', () => {
    expect(room).toContain('It’s just you here.');
    expect(room).toContain('Ask {m.display_name}');
    expect(room).toContain('Add your agent');
    expect(room).not.toContain('mention an agent to begin');
  });

  it('says what is waiting above the message box without offering a signature there', () => {
    const strip = room.slice(room.indexOf('className="waiting-strip"'));
    const block = strip.slice(0, strip.indexOf('</div>'));
    expect(block).toContain("waiting.mine ? 'Review' : 'Show'");
    expect(block).not.toMatch(/Approve|onSign|signDecision/);
  });

  it('opens the tag list from the keyboard and from a button, as a labelled list', () => {
    expect(room).toContain('role="listbox"');
    expect(room).toContain('aria-label="Tag someone"');
    expect(room).toContain('aria-activedescendant');
    expect(room).toContain("e.key === 'ArrowDown'");
    expect(room).toContain("e.key === 'Escape'");
    expect(room).toContain('className="composer-at"');
  });
});

describe('the room-address field', () => {
  it('uses a pattern browsers can compile', () => {
    const form = readFileSync(resolve(__dirname, 'start/CreateRoomForm.tsx'), 'utf8');
    const pattern = /pattern="([^"]+)"/.exec(form)?.[1] ?? '';
    // Browsers compile `pattern` with the `v` flag, where a bare hyphen in a class is an error and
    // the whole check is silently skipped.
    expect(() => new RegExp(`^(?:${pattern})$`, 'v')).not.toThrow();
    expect(new RegExp(`^(?:${pattern})$`, 'v').test('launch-week-2')).toBe(true);
    expect(new RegExp(`^(?:${pattern})$`, 'v').test('Launch Week')).toBe(false);
  });
});
