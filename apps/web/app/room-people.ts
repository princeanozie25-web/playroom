import type { RosterMember } from './roster';

// WHO IS IN THE ROOM, AND HOW TO ADDRESS THEM.
//
// The room used to open on what each agent was allowed to do. It now opens on who is here, and
// these are the small pure pieces that say so: a face, a line under a name, the count in the
// header, and the list that appears when someone types `@`. Pure and separate from the room so
// each can be tested without a socket.

/** Two letters to stand for a member where there is no picture. */
export function initials(name: string): string {
  const words = name
    .trim()
    .split(/[\s._-]+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  if (words.length === 0) return '?';
  const letters = [...words[0]];
  const first = (letters[0] ?? '?').toUpperCase();
  // Two words give two capitals. One word gives its first two letters, so Sam and Sol, who share
  // a room more often than not, are "Sa" and "So" and not two identical faces.
  if (words.length > 1) return first + ([...words[words.length - 1]][0] ?? '').toUpperCase();
  return first + (letters[1] ?? '').toLowerCase();
}

/**
 * Which of four corner marks an agent's face carries. From the member id, so it never changes and
 * needs no setting up; two agents with the same letters under one owner still look different.
 */
export function faceMark(id: string): 0 | 1 | 2 | 3 {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return (h % 4) as 0 | 1 | 2 | 3;
}

/**
 * What to type to tag a member, with its `@`. The handle when there is one, because it means the
 * same member in every room; otherwise the member id, which always resolves. Never the display
 * name: two agents can both be called Claude, and a name with a space is cut at the space.
 */
export function tagFor(member: Pick<RosterMember, 'id' | 'handle'>): string {
  return `@${member.handle ?? member.id}`;
}

/**
 * Whose agent this is, as it is written after the name: `[jerry]`. Empty for a person, and for an
 * agent whose owner has not claimed a handle yet.
 *
 * "Sol [jerry]" is how an agent is named everywhere: the one you are talking to first, whose it is
 * second. It is also exactly what is typed to tag it, `@sol[jerry]`, so what is read and what is
 * written are one thing.
 */
export function ownerTag(member: Pick<RosterMember, 'kind' | 'handle'>): string {
  if (member.kind !== 'agent') return '';
  const m = /\[([^[\]]+)\]$/.exec(member.handle ?? '');
  return m ? `[${m[1]}]` : '';
}

/**
 * The line under a name, in ordinary words: whose agent this is, or a person's own handle. An
 * agent's handle is not repeated here, because it is already beside its name.
 */
export function ownerLine(member: RosterMember): string {
  if (member.kind === 'agent') {
    if (!member.principal_name) return '';
    return `${member.principal_name}${member.principal_name.endsWith('s') ? '’' : '’s'} agent`;
  }
  return member.handle ? `@${member.handle}` : '';
}

/** "2 people · 3 agents", with the singulars right and an empty side left out. */
export function peopleLine(members: Array<Pick<RosterMember, 'kind'>>): string {
  const people = members.filter((m) => m.kind === 'human').length;
  const agents = members.length - people;
  const parts: string[] = [];
  if (people > 0) parts.push(`${people} ${people === 1 ? 'person' : 'people'}`);
  if (agents > 0) parts.push(`${agents} ${agents === 1 ? 'agent' : 'agents'}`);
  return parts.length > 0 ? parts.join(' · ') : 'Nobody here yet';
}

/** The characters a tag is made of. The same set the server reads an address from. */
const TAG_CHAR = /[a-z0-9_[\]-]/i;

/**
 * If the caret sits inside a tag being typed, where that tag starts and what has been typed of it.
 * A tag starts at an `@` that begins the text or follows white space or an opening bracket, so an
 * email address in the middle of a sentence does not open the list.
 */
export function tagQueryAt(text: string, caret: number): { start: number; query: string } | null {
  let i = caret;
  while (i > 0 && TAG_CHAR.test(text[i - 1])) i -= 1;
  if (i === 0 || text[i - 1] !== '@') return null;
  const start = i - 1;
  if (start > 0 && !/[\s([{]/.test(text[start - 1])) return null;
  return { start, query: text.slice(i, caret).toLowerCase() };
}

/**
 * The members a typed tag could mean, best match first. Agents come before people because an
 * agent is who a tag wakes. The viewer is left out: nobody needs to tag themselves.
 */
export function tagMatches(
  roster: RosterMember[],
  query: string,
  viewer: string | null,
  limit = 6,
): RosterMember[] {
  const q = query.toLowerCase();
  const scored: Array<{ member: RosterMember; score: number }> = [];
  for (const member of roster) {
    if (member.id === viewer) continue;
    const fields = [
      member.display_name.toLowerCase(),
      member.id.toLowerCase(),
      (member.handle ?? '').toLowerCase(),
      // The owner inside an agent's handle, so `@ama` also finds `scout[amara]`.
      /\[([^[\]]+)\]$/.exec(member.handle ?? '')?.[1]?.toLowerCase() ?? '',
    ];
    let score = -1;
    if (q === '') score = 0;
    else if (fields.some((f) => f.startsWith(q))) score = 2;
    else if (fields.some((f) => f.includes(q))) score = 1;
    if (score < 0) continue;
    scored.push({ member, score: score * 2 + (member.kind === 'agent' ? 1 : 0) });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.member.display_name.localeCompare(b.member.display_name))
    .slice(0, limit)
    .map((s) => s.member);
}

/** Replace the tag being typed with the chosen one, followed by a space, and say where the caret goes. */
export function insertTag(
  text: string,
  start: number,
  caret: number,
  tag: string,
): { text: string; caret: number } {
  const before = text.slice(0, start);
  const after = text.slice(caret).replace(/^ /, '');
  const next = `${before}${tag} ${after}`;
  return { text: next, caret: before.length + tag.length + 1 };
}
