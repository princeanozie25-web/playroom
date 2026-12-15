import type { AttentionView, RoomFace, RoomItem } from '../attention';
import type { FaceMember } from '../Face';
import { principalAccent } from '../badge';

// HOW A ROOM AND THE MEMBERS IN IT ARE NAMED ON THE SIGNED-IN SCREENS.
//
// Pure, and safe to load in the browser: the list of rooms, the column of rooms beside an open
// conversation and an agent's profile all say the same things about the same view, so the words
// are worked out once, here. Nothing in this file fetches anything.

/** A member's name as the view knows it, or its id when the view does not. */
export function nameOf(view: Pick<AttentionView, 'names'>, id: string): string {
  return view.names[id] ?? id;
}

/** Whose agent a handle says it is, as written after a name: `[jerry]`. Empty when it says nothing. */
export function ownerTagOf(handle: string | null | undefined): string {
  const owner = /\[([^[\]]+)\]$/.exec(handle ?? '');
  return owner ? `[${owner[1]}]` : '';
}

/** Who said the last thing, as a list names them: "You", "Jerry", or "Sol [jerry]". */
export function speaker(
  view: Pick<AttentionView, 'member_id' | 'names' | 'handles'>,
  id: string,
): string {
  if (id === view.member_id) return 'You';
  const tag = ownerTagOf(view.handles[id]);
  return tag ? `${nameOf(view, id)} ${tag}` : nameOf(view, id);
}

/** A room member as a face: a person in their own colour, an agent tinted in its owner's. */
export function faceOf(m: RoomFace): FaceMember {
  const colour = principalAccent(m.ordinal);
  return {
    id: m.id,
    kind: m.kind,
    display_name: m.display_name,
    face: m.face,
    accent: m.kind === 'agent' ? colour : null,
    colour,
  };
}

/** The rooms a member is in, of the rooms the viewer can see, in the view's own order. */
export function roomsWith(view: Pick<AttentionView, 'rooms'>, memberId: string): RoomItem[] {
  return view.rooms.filter((room) => (room.members ?? []).some((m) => m.id === memberId));
}

/**
 * The rooms the viewer could add this agent to: ones they created that it is not already in.
 * The api decides again when asked; this only keeps a room off the list that would be refused.
 */
export function roomsToAdd(view: Pick<AttentionView, 'rooms'>, agentId: string): RoomItem[] {
  return view.rooms.filter(
    (room) => room.owned && !(room.members ?? []).some((m) => m.id === agentId),
  );
}
