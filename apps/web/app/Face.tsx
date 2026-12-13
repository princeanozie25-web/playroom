import { agentFace } from '@playroom/shared';
import type { RosterMember } from './roster';
import { faceMark, initials } from './room-people';
import { HOOK, pr } from './hooks';

// A FACE FOR EVERY MEMBER.
//
// The room identified a speaker with an 8px glyph, so a handoff between two agents could only be
// followed by reading names. A face is the same information at a size the eye can track: a circle
// for a person, a rounded square for an agent. SHAPE carries the difference, never colour alone,
// which is the rule the glyph already followed.
//
// A PERSON SHOWS THEIR LETTERS; AN AGENT SHOWS A ROBOT, unless its owner chose it another face
// from the short list in `@playroom/shared`. So an agent reads as an agent before a word of it is
// read, and nobody has to set anything up for that to be true.
//
// An agent takes its owner's accent, so two people's agents are told apart at a glance and one
// person's agents read as a set. The small corner mark differs per agent (from its id), so two of
// one owner's agents with the same letters still differ. An agent that holds a badge shows a dot:
// the badge is what makes an agent accountable here, so it stays visible on the face even though
// what the badge allows is now one tap away rather than spelled out in the header.
//
// Decorative: the name beside it is the accessible label, so the face is hidden from a screen
// reader and never the only place a member is identified.
/** As much of a member as a face needs. The roster's record fits, and so does a lighter one. */
export type FaceMember = Pick<RosterMember, 'id' | 'kind' | 'display_name'> &
  Partial<Pick<RosterMember, 'accent' | 'colour' | 'face' | 'badge_hash'>>;

export function Face({
  member,
  name,
  size = 'md',
}: {
  member?: FaceMember;
  /** Shown as letters when the roster does not know this member. */
  name: string;
  /** `lg` is the one on a profile. */
  size?: 'sm' | 'md' | 'lg';
}) {
  const agent = member?.kind === 'agent';
  // A person wears the colour their agents are tinted with, so the two read as belonging together.
  const tint = member?.accent ?? member?.colour ?? null;
  return (
    <span
      className={`face face--${agent ? 'agent' : 'human'} face--${size}`}
      aria-hidden="true"
      {...pr(HOOK.face)}
      data-pr-kind={member?.kind ?? 'unknown'}
      {...(agent ? { 'data-face-mark': faceMark(member.id) } : {})}
      {...(agent && member.badge_hash != null ? { 'data-face-badged': '' } : {})}
      {...(tint != null ? { 'data-accent': tint } : {})}
    >
      {agent ? (
        <span className="face__pic">{agentFace(member.face)}</span>
      ) : (
        initials(member?.display_name ?? name)
      )}
    </span>
  );
}
