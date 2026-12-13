import type { RosterMember } from './roster';

// THE SMALL THINGS A CONVERSATION NEEDS BESIDES ITS WORDS: when each thing was said, which day it
// was, and who a tag in the text points at. Pure and separate from the room, so each can be tested
// without a socket or a clock.

/** "10:42". The reader's own clock, twenty-four hours, no seconds. */
export function clockTime(ts: string): string {
  const at = new Date(ts);
  if (Number.isNaN(at.getTime())) return '';
  return at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

/** The reader's local day a moment falls on, as a sortable key. Empty when the moment is unreadable. */
export function dayKey(ts: string): string {
  const at = new Date(ts);
  if (Number.isNaN(at.getTime())) return '';
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

/** "Today", "Yesterday", or the date in words. The year is said only when it is not this one. */
export function dayLabel(ts: string, now: Date): string {
  const at = new Date(ts);
  if (Number.isNaN(at.getTime())) return '';
  const start = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((start(now) - start(at)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return at.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** The time beside a room in the list: the clock today, "Yesterday", then a short date. */
export function listTime(ts: string, now: Date): string {
  const label = dayLabel(ts, now);
  if (label === '') return '';
  if (label === 'Today') return clockTime(ts);
  if (label === 'Yesterday') return label;
  return new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/**
 * Where a new day starts in a list of things said: the index of the first one on each day, with the
 * words to show above it. Things with no time of their own (a card, a chip) never start a day.
 */
export function dayMarks(items: Array<{ ts?: string }>, now: Date): Map<number, string> {
  const marks = new Map<number, string>();
  let last = '';
  items.forEach((item, i) => {
    if (!item.ts) return;
    const key = dayKey(item.ts);
    if (key === '' || key === last) return;
    last = key;
    marks.set(i, dayLabel(item.ts, now));
  });
  return marks;
}

/**
 * Every way a member of this room can be tagged, lowercase and without the `@`, pointing at that
 * member: the full handle, the member id, and the short forms (an agent's own name, a display
 * name) wherever exactly one member here answers to them. A short form two members share points at
 * nobody, the same rule the server applies.
 */
export function tagIndex(members: RosterMember[]): Map<string, RosterMember> {
  const exact = new Map<string, RosterMember>();
  const loose = new Map<string, RosterMember | null>();
  const offer = (key: string | null | undefined, member: RosterMember): void => {
    if (!key) return;
    const k = key.toLowerCase();
    loose.set(k, loose.has(k) && loose.get(k) !== member ? null : member);
  };
  for (const m of members) {
    exact.set(m.id.toLowerCase(), m);
    if (m.handle) exact.set(m.handle.toLowerCase(), m);
    offer(m.handle?.replace(/\[.*$/, ''), m);
    if (/^[a-z0-9_-]+$/i.test(m.display_name)) offer(m.display_name, m);
  }
  for (const [key, member] of loose) {
    if (member && !exact.has(key)) exact.set(key, member);
  }
  return exact;
}

export interface TalkPart {
  text: string;
  /** Set when this part is a tag that points at a member of the room. */
  member?: RosterMember;
}

const TAG = /@[a-z0-9_-]+(?:\[[a-z0-9-]+\])?/gi;
const BEFORE_A_TAG = /[a-z0-9@_-]/i;

/**
 * Cut a line of talk into plain text and the tags in it that point at somebody here. A tag that
 * points at nobody stays plain text: colouring it would say it reached someone when it did not.
 * The shape read is the one the server reads an address from.
 */
export function splitTags(text: string, index: Map<string, RosterMember>): TalkPart[] {
  const parts: TalkPart[] = [];
  let from = 0;
  for (const found of text.matchAll(TAG)) {
    const at = found.index ?? 0;
    if (at > 0 && BEFORE_A_TAG.test(text[at - 1])) continue;
    const member = index.get(found[0].slice(1).toLowerCase());
    if (!member) continue;
    if (at > from) parts.push({ text: text.slice(from, at) });
    parts.push({ text: found[0], member });
    from = at + found[0].length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

/**
 * A line the room itself wrote, with the member id it opens on said as that member's name. The api
 * writes these about a member by id, which is exact but is not what anyone in the room calls them.
 */
export function systemNote(
  text: string,
  members: Array<Pick<RosterMember, 'id' | 'display_name'>>,
): string {
  for (const m of members) {
    if (text.startsWith(`${m.id} `)) return m.display_name + text.slice(m.id.length);
  }
  return text;
}
