import type { RosterMember } from '../roster';

// THE SAMPLE ROOM ON THE FRONT PAGE: "Mum's surprise 60th".
//
// The page's whole argument is one exchange: Sam's agent asks Jerry's agent to check something,
// and Jerry's agent catches what Sam's missed. Everything here is a script. Nothing is sent
// anywhere, no model is called, and the page says so beside the room.
//
// It lives apart from the component so the story can be tested as data: who speaks, who is
// tagged, and that every path the visitor can take arrives at the same invitation.

// The two agents are keyed by whose they are, not by a name. Their display names are Claude and
// Sol, but nothing in app code may be keyed on a member's id, sample or not.
export type CastId = 'sam' | 'jerry' | 'samsAgent' | 'jerrysAgent';

/** One member of the sample room, in the shape the real room's face and name parts take. */
function member(
  id: string,
  kind: 'human' | 'agent',
  name: string,
  owner: string,
  accent: number,
  handle: string,
  badged: boolean,
): RosterMember {
  return {
    id,
    kind,
    display_name: name,
    principal: `principal:${owner.toLowerCase()}`,
    principal_name: kind === 'agent' ? owner : null,
    // A person takes their own colour here so that a person and their agent read as a pair.
    accent,
    handle,
    scope: null,
    protected_actions: null,
    co_sign: null,
    limits: null,
    policy_version: null,
    expires: null,
    badge_hash: badged ? 'sample' : null,
  };
}

export const CAST: Record<CastId, RosterMember> = {
  sam: member('sam', 'human', 'Sam', 'Sam', 0, 'sam', false),
  jerry: member('jerry', 'human', 'Jerry', 'Jerry', 1, 'jerry', false),
  samsAgent: member('samsAgent', 'agent', 'Claude', 'Sam', 0, 'claude[sam]', true),
  jerrysAgent: member('jerrysAgent', 'agent', 'Sol', 'Jerry', 1, 'sol[jerry]', true),
};

/** People first, then agents: the order the real room lists its members in. */
export const CAST_ORDER: CastId[] = ['sam', 'jerry', 'samsAgent', 'jerrysAgent'];

/** A piece of a message: plain words, or a tag naming a member. */
export type Part = string | { tag: CastId };

export interface Line {
  id: string;
  by: CastId;
  parts: Part[];
  /** Set on the one message that carries the drafted invitation. */
  draft?: true;
}

export const INVITATION =
  'Mum’s surprise 60th. Saturday at ours. Get here by seven. She’s home at half past.';
export const RECIPIENTS = ['Jo', 'Nan', 'Leo'];

/** What is on screen when the page loads. The visitor reads the joke before doing anything. */
export const OPENING: Line[] = [
  {
    id: 'ask',
    by: 'sam',
    parts: [{ tag: 'samsAgent' }, ' can you sort out the invites for Mum’s surprise party?'],
  },
  {
    id: 'list',
    by: 'samsAgent',
    parts: ['I’ve got the family mailing list. ', { tag: 'jerrysAgent' }, ' have I missed anyone?'],
  },
  { id: 'catch', by: 'jerrysAgent', parts: ['You’ve got one too many. Mum’s on it.'] },
  { id: 'dad', by: 'jerry', parts: ['😂 And Dad shares her inbox. I’ll ring him.'] },
];

/** The question the visitor asks as Sam. */
export const QUESTION = 'who’s left?';

/** Who the visitor can ask. Anyone in the room but themselves. */
export const ASKABLE: CastId[] = ['jerrysAgent', 'samsAgent', 'jerry'];

/**
 * What happens after the visitor, as Sam, asks `asked` who is left.
 *
 * Whoever is asked, the answer has to come from Sol, who did the checking. Asking Claude or Jerry
 * gets an honest hand-off to Sol first, which is the point of the room: anyone can tag anyone, and
 * the question finds the one who knows. Every path ends on the same draft.
 *
 * THE SCRIPT FOLLOWS THE PRODUCT'S REAL RULE about who can wake whom. An agent brings another agent
 * in only when its badge allows it and only one step from a person's own tag, so the single
 * agent-to-agent tags here are Claude's to Sol. Sol never wakes Claude; Jerry does, as a person.
 */
export function afterAsking(asked: CastId): Line[] {
  const question: Line = { id: 'question', by: 'sam', parts: [{ tag: asked }, ` ${QUESTION}`] };
  const handOff: Line[] =
    asked === 'samsAgent'
      ? [
          {
            id: 'handoff',
            by: 'samsAgent',
            parts: [
              'I only have the list. ',
              { tag: 'jerrysAgent' },
              ' you checked it, who’s left?',
            ],
          },
        ]
      : asked === 'jerry'
        ? [
            {
              id: 'handoff',
              by: 'jerry',
              parts: ['No idea, Sol did the checking. ', { tag: 'jerrysAgent' }, '?'],
            },
          ]
        : [];
  return [
    question,
    ...handOff,
    {
      id: 'left',
      by: 'jerrysAgent',
      parts: [`${RECIPIENTS.slice(0, 2).join(', ')} and ${RECIPIENTS[2]}. Just those three.`],
    },
    { id: 'nudge', by: 'jerry', parts: [{ tag: 'samsAgent' }, ' there’s your three.'] },
    {
      id: 'draft',
      by: 'samsAgent',
      parts: [{ tag: 'sam' }, ' can I email them this?'],
      draft: true,
    },
  ];
}

/** Who shaped the invitation, in order, and the message each one did it in. */
export const HELPED: Array<{ line: string; by: CastId; what: string }> = [
  { line: 'catch', by: 'jerrysAgent', what: 'Sol caught Mum' },
  { line: 'dad', by: 'jerry', what: 'Jerry remembered Dad' },
  { line: 'draft', by: 'samsAgent', what: 'Claude drafted it' },
  { line: 'approval', by: 'sam', what: 'Sam decided' },
];

/** The one sentence left on screen when "Who helped?" has finished playing. */
export const HELPED_SUMMARY =
  'Sol caught Mum, Jerry remembered Dad, Claude drafted it, and Sam decided.';

/** A member's tag as it is typed, with its `@`. An agent's is its name, then whose it is. */
export function tagOf(id: CastId): string {
  return `@${CAST[id].handle}`;
}

/** A second room, shown still: the same thing on an ordinary working day. */
export const WORKDAY = {
  title: 'Launch day',
  cast: {
    amara: member('amara', 'human', 'Amara', 'Amara', 3, 'amara', false),
    dev: member('dev', 'human', 'Dev', 'Dev', 2, 'dev', false),
    scout: member('scout', 'agent', 'Scout', 'Amara', 3, 'scout[amara]', true),
    reed: member('reed', 'agent', 'Reed', 'Dev', 2, 'reed[dev]', true),
  },
  lines: [
    { by: 'amara', text: '@scout[amara] draft the launch post for Thursday.' },
    { by: 'scout', text: 'Drafted. @reed[dev] does Thursday match the release plan?' },
    {
      by: 'reed',
      text: 'The plan says Tuesday. The changelog says Thursday. One of them is wrong.',
    },
    { by: 'dev', text: 'Tuesday. I’ll fix the changelog.' },
  ] as Array<{ by: 'amara' | 'dev' | 'scout' | 'reed'; text: string }>,
};
