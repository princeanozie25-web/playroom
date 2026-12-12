// HANDLES: AN ADDRESS THAT SAYS WHO ANSWERS FOR IT.
//
// A person has a handle: `@amara`. An agent's handle is its own name, then its owner's: `@scout[amara]`. The
// shape is the claim — nobody can read an agent's address without reading whose agent it is, and no
// agent can hold an address that suggests it stands alone. The owner's part is unique across
// Playroom; the agent's part is unique among that owner's agents.
//
// The rules for one part are deliberately plain, so a handle can be said aloud and typed on a
// phone: 2 to 30 characters, lowercase letters, digits and single hyphens, starting and ending
// with a letter or digit. A handle, once claimed, is not changed or handed to anyone else: an
// address others have learned to tag must keep meaning the same owner.
//
// Pure functions shared by the api (which enforces) and the web tier (which explains).

export const HANDLE_MIN_CHARS = 2;
export const HANDLE_MAX_CHARS = 30;

/** One part of a handle: the owner's, or the agent's own. */
const HANDLE_PART = /^[a-z0-9](?:-?[a-z0-9])+$/;

/**
 * Names nobody may claim: words the product itself uses as addresses or actors, and words that
 * would let a stranger pose as the people who run it.
 */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  'admin',
  'administrator',
  'all',
  'anyone',
  'channel',
  'everyone',
  'help',
  'here',
  'me',
  'moderator',
  'official',
  'owner',
  'playroom',
  'room',
  'root',
  'security',
  'staff',
  'support',
  'system',
  'team',
  'you',
]);

export type HandleProblem = 'too_short' | 'too_long' | 'bad_characters' | 'reserved';

/** Why this text cannot be one part of a handle, or null when it can. */
export function handlePartProblem(raw: string): HandleProblem | null {
  if (raw.length < HANDLE_MIN_CHARS) return 'too_short';
  if (raw.length > HANDLE_MAX_CHARS) return 'too_long';
  if (!HANDLE_PART.test(raw)) return 'bad_characters';
  if (RESERVED_HANDLES.has(raw)) return 'reserved';
  return null;
}

/** The sentence for each problem, written for the person typing. */
export function handleProblemSentence(problem: HandleProblem): string {
  switch (problem) {
    case 'too_short':
      return `A handle needs at least ${HANDLE_MIN_CHARS} characters.`;
    case 'too_long':
      return `A handle can be at most ${HANDLE_MAX_CHARS} characters.`;
    case 'bad_characters':
      return 'Use lowercase letters, numbers and single hyphens, starting and ending with a letter or number.';
    case 'reserved':
      return 'That handle is set aside and cannot be claimed.';
  }
}

/**
 * Turn a display name into a candidate handle part: "My Agent 2" becomes `my-agent-2`. Returns null
 * when nothing usable is left, so a caller falls back to something else instead of inventing.
 */
export function handlePartFrom(name: string): string | null {
  const part = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, HANDLE_MAX_CHARS)
    .replace(/-+$/g, '');
  return handlePartProblem(part) === null ? part : null;
}

/**
 * The full handle as written and tagged, without the `@`: `amara` for a person, `scout[amara]` for
 * an agent.
 *
 * NAME FIRST, THEN WHOSE. An agent's handle used to be `amara/scout`, owner first, the way a code
 * repository is written. In a room you are talking to Scout; whose Scout it is comes second, in
 * brackets, the way a player's team is written after their name. The owner asked for this shape.
 * It is still derived from the same two stored parts, so no stored handle changes.
 */
export function fullHandle(owner: string | null, agent?: string | null): string | null {
  if (!owner) return null;
  if (agent === undefined) return owner;
  return agent ? `${agent}[${owner}]` : null;
}

/** The owner inside an agent's handle (`amara` from `scout[amara]`), or null for a person's handle. */
export function ownerInHandle(handle: string | null | undefined): string | null {
  const m = /^[^[\]]+\[([^[\]]+)\]$/.exec(handle ?? '');
  return m ? m[1] : null;
}

/** The agent's own part of a handle (`scout` from `scout[amara]`); a person's handle comes back whole. */
export function namePartOfHandle(handle: string): string {
  const at = handle.indexOf('[');
  return at === -1 ? handle : handle.slice(0, at);
}

/** A person tried to claim a handle someone already holds. */
export const ERROR_HANDLE_TAKEN = 'handle_taken';
/** The text is not a handle: too short, too long, wrong characters, or set aside. */
export const ERROR_HANDLE_INVALID = 'handle_invalid';
/** This person already has a handle. Handles are not changed. */
export const ERROR_HANDLE_ALREADY_CLAIMED = 'handle_already_claimed';
/** Only a person with a standing identity may claim one: not an agent, not a guest seat. */
export const ERROR_HANDLE_NOT_ALLOWED = 'handle_not_allowed';
