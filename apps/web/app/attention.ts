import { viewerCredential } from './session';

// WHAT NEEDS YOU, FETCHED FROM THE API — the home screen's only source (see apps/api/src/attention.ts).
//
// Same discipline as roster.ts and orders.ts: the credential stays in the web tier's process, the
// read happens in a server component, and nothing on the screen is invented here. Every row is a
// fact the API derived from the event log.

export type AttentionEffect =
  | { kind: 'write'; medium: string; target: string }
  | { kind: 'summon'; member: string }
  | { kind: 'record'; resource: string };

export interface NeedsYouItem {
  room_id: string;
  room_title: string;
  decision_id: string;
  action: string;
  subject: string;
  requested_by: string;
  asked_at: string;
  expires_at: string;
  effect: AttentionEffect;
}

export interface WorkingItem {
  room_id: string;
  room_title: string;
  member: string;
  started_at: string;
}

export interface DoneItem {
  room_id: string;
  room_title: string;
  decision_id: string;
  action: string;
  resolution: string;
  signed_by: string;
  answered_at: string;
}

export interface RoomItem {
  id: string;
  title: string;
  last_activity: string | null;
  /** Whether the viewer created this room, and so may add their agents to it. */
  owned: boolean;
  /** Who is in the room, people first. */
  members?: RoomFace[];
  /** The last thing anyone said there, or null for a room nobody has spoken in. */
  last?: RoomLastLine | null;
  /** Whether something was said after the viewer last looked, by someone else. */
  unread?: boolean;
}

export interface RoomFace {
  id: string;
  kind: 'human' | 'agent';
  display_name: string;
  face: string | null;
  /** The owner's ordinal: the colour a person shares with their agents comes from it. */
  ordinal: number;
}

export interface RoomLastLine {
  seq: number;
  author: string;
  text: string;
  at: string;
}

export interface MyAgent {
  id: string;
  display_name: string;
  handle: string | null;
  /** The face its owner chose, or null for the robot every agent starts with. */
  face?: string | null;
  /** True for an agent its owner runs on their own assistant; false for one hosted here. */
  owner_run: boolean;
}

export interface AttentionView {
  member_id: string;
  /** The viewer's owner's ordinal, for the colour their own face is drawn in. */
  ordinal?: number | null;
  /** The viewer's own handle, or null if they have not claimed one. */
  handle: string | null;
  /** Whether the viewer may claim one now. */
  can_claim_handle: boolean;
  /** Full handles of the members this view mentions, by member id. */
  handles: Record<string, string>;
  /** The viewer's own agents and the address each answers to. */
  my_agents: MyAgent[];
  /** Whether the viewer may create agents of their own. */
  can_create_agents: boolean;
  names: Record<string, string>;
  needs_you: NeedsYouItem[];
  working: WorkingItem[];
  done: DoneItem[];
  rooms: RoomItem[];
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

/** The viewer's attention view, or null when they hold no credential the API accepts. */
export async function loadAttention(): Promise<AttentionView | null> {
  const credential = await viewerCredential();
  if (!credential) return null;
  const res = await fetch(`${API_URL}/attention`, {
    cache: 'no-store',
    headers: { authorization: `Bearer ${credential.token}` },
  });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`GET /attention failed: ${res.status}`);
  return (await res.json()) as AttentionView;
}

/**
 * A time as a person would say it, relative to `now`: "just now", "4 minutes ago", "in 3 hours".
 * Pure, with `now` passed in, so the words can be tested and a render is consistent with itself.
 */
export function relativeTime(iso: string, now: Date): string {
  const seconds = Math.round((new Date(iso).getTime() - now.getTime()) / 1000);
  const ahead = seconds > 0;
  const s = Math.abs(seconds);
  if (s < 45) return ahead ? 'in a moment' : 'just now';
  const units: Array<[number, string]> = [
    [60, 'minute'],
    [60 * 60, 'hour'],
    [60 * 60 * 24, 'day'],
  ];
  let amount = Math.round(s / 60);
  let unit = 'minute';
  for (const [size, name] of units) {
    if (s >= size) {
      amount = Math.round(s / size);
      unit = name;
    }
  }
  const words = `${amount} ${unit}${amount === 1 ? '' : 's'}`;
  return ahead ? `in ${words}` : `${words} ago`;
}

/** The headline: how many things are waiting on this person, in words. */
export function headline(count: number): string {
  if (count === 0) return 'Nothing needs you';
  return count === 1 ? '1 thing needs you' : `${count} things need you`;
}
