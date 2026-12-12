import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  clockTime,
  dayKey,
  dayLabel,
  dayMarks,
  splitTags,
  systemNote,
  tagIndex,
} from './room-talk';
import type { RosterMember } from './roster';

// THE CONVERSATION'S SMALL PARTS: the time on a line, the mark where a day begins, and the tags in
// the talk coloured as whoever they point at. The rule that matters most is the last one: a tag is
// coloured only when it points at exactly one member of this room, because colour there says "this
// reached someone".

const member = (over: Partial<RosterMember> & Pick<RosterMember, 'id' | 'kind'>): RosterMember => ({
  display_name: over.id,
  principal: 'principal:x',
  principal_name: null,
  accent: null,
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

const sam = member({ id: 'm-sam', kind: 'human', display_name: 'Sam', handle: 'sam', colour: 0 });
const jerry = member({ id: 'm-jerry', kind: 'human', display_name: 'Jerry', handle: 'jerry' });
const claude = member({
  id: 'ag-1',
  kind: 'agent',
  display_name: 'Claude',
  handle: 'claude[sam]',
  accent: 0,
});
const sol = member({
  id: 'ag-2',
  kind: 'agent',
  display_name: 'Sol',
  handle: 'sol[jerry]',
  accent: 1,
});
const otherSol = member({ id: 'ag-3', kind: 'agent', display_name: 'Sol', handle: 'sol[sam]' });

describe('the time on a line', () => {
  it('is hours and minutes on a twenty-four hour clock, and nothing for a moment it cannot read', () => {
    expect(clockTime(new Date(2026, 11, 12, 9, 5).toISOString())).toBe('09:05');
    expect(clockTime(new Date(2026, 11, 12, 22, 42).toISOString())).toBe('22:42');
    expect(clockTime('not a time')).toBe('');
  });
});

describe('where a day begins', () => {
  const now = new Date(2026, 11, 12, 15, 0);
  const at = (d: number, h: number): string => new Date(2026, 11, d, h, 0).toISOString();

  it('says Today, Yesterday, then the date in words', () => {
    expect(dayLabel(at(12, 1), now)).toBe('Today');
    expect(dayLabel(at(11, 23), now)).toBe('Yesterday');
    expect(dayLabel(at(9, 12), now)).toBe('Wednesday 9 December');
    expect(dayLabel(new Date(2025, 11, 31, 12).toISOString(), now)).toContain('2025');
    expect(dayKey(at(9, 12))).toBe('2026-12-09');
  });

  it('marks the first thing said on each day, and never a card or chip with no time of its own', () => {
    const marks = dayMarks(
      [{}, { ts: at(11, 9) }, { ts: at(11, 10) }, {}, { ts: at(12, 8) }, { ts: at(12, 9) }],
      now,
    );
    expect([...marks]).toEqual([
      [1, 'Yesterday'],
      [4, 'Today'],
    ]);
    expect(dayMarks([{ ts: 'nonsense' }], now).size).toBe(0);
  });
});

describe('the tags in a line of talk', () => {
  const index = tagIndex([sam, jerry, claude, sol]);
  const tagged = (text: string, idx = index): Array<[string, string | undefined]> =>
    splitTags(text, idx).map((p) => [p.text, p.member?.id]);

  it('finds a person, an agent by its full address, and leaves the words between alone', () => {
    expect(tagged('@claude[sam] who’s picking Mum up?')).toEqual([
      ['@claude[sam]', 'ag-1'],
      [' who’s picking Mum up?', undefined],
    ]);
    expect(tagged('Jerry’s down for half four. @sol[jerry] what’s he told her?')).toEqual([
      ['Jerry’s down for half four. ', undefined],
      ['@sol[jerry]', 'ag-2'],
      [' what’s he told her?', undefined],
    ]);
    expect(tagged('@JERRY, you said so')).toEqual([
      ['@JERRY', 'm-jerry'],
      [', you said so', undefined],
    ]);
  });

  it('takes the short form only while one member here answers to it', () => {
    expect(tagged('@sol are you there')[0]).toEqual(['@sol', 'ag-2']);
    // Two Sols in the room: the short form points at neither, the full forms still point at each.
    const two = tagIndex([sam, jerry, claude, sol, otherSol]);
    expect(tagged('@sol are you there', two)).toEqual([['@sol are you there', undefined]]);
    expect(tagged('@sol[sam]', two)).toEqual([['@sol[sam]', 'ag-3']]);
    expect(tagged('@sol[jerry]', two)).toEqual([['@sol[jerry]', 'ag-2']]);
  });

  it('leaves alone a tag that points at nobody here, an email address, and a doubled @', () => {
    expect(tagged('ask @nobody about it')).toEqual([['ask @nobody about it', undefined]]);
    expect(tagged('write to sam@jerry.example')).toEqual([
      ['write to sam@jerry.example', undefined],
    ]);
    expect(tagged('@@sam')).toEqual([['@@sam', undefined]]);
    expect(tagged('')).toEqual([]);
  });

  it('never turns the talk into anything but text', () => {
    const parts = splitTags('<b>@sam</b> <script>', index);
    expect(parts.map((p) => p.text).join('')).toBe('<b>@sam</b> <script>');
  });
});

describe('a line the room itself wrote', () => {
  it('says a member by name where the api wrote their id, and changes nothing else', () => {
    expect(systemNote('ag-1 runs on its owner\u2019s own assistant.', [claude, sol])).toBe(
      'Claude runs on its owner\u2019s own assistant.',
    );
    expect(systemNote('The room has reached today\u2019s limit.', [claude])).toBe(
      'The room has reached today\u2019s limit.',
    );
    // Only at the start, and only a whole id: "ag-10" is not "ag-1".
    expect(systemNote('ag-10 cannot be reached.', [claude])).toBe('ag-10 cannot be reached.');
  });
});

describe('the room draws them', () => {
  const room = readFileSync(resolve(__dirname, 'r/[id]/Room.tsx'), 'utf8');
  const css = readFileSync(resolve(__dirname, 'globals.css'), 'utf8');

  it('puts a time on a person’s line and on an agent’s, and a mark where a day begins', () => {
    expect(room.match(/<time className="byline-time"/g)).toHaveLength(2);
    expect(room.match(/className="day-mark"/g)).toHaveLength(2);
    expect(room.match(/<Tagged text=/g)).toHaveLength(2);
  });

  it('keeps the message box at 16px with 44px controls, so a phone neither zooms nor misses', () => {
    expect(css).toMatch(/textarea\.what \{[^}]*font-size: 16px/);
    expect(css).toMatch(/button\.composer-send \{[^}]*min-height: 44px/);
    expect(room).toContain('className="composer-send"');
    expect(room).toContain('aria-label="Send"');
    expect(room).toContain('className="room-back"');
  });

  it('gives a person the colour their agents are tinted with, without making them look like one', () => {
    const roster = readFileSync(resolve(__dirname, 'roster.ts'), 'utf8');
    expect(roster).toContain('colour: principalAccent(m.principal_ordinal)');
    expect(roster).toContain(
      "accent: m.kind === 'agent' ? principalAccent(m.principal_ordinal) : null",
    );
    expect(css).toMatch(/\.face--human\[data-accent\] \{[^}]*background: var\(--accent\)/);
  });
});
