import { principalAccent } from './badge';
import { viewerCredential } from './session';

// THE ROSTER, FETCHED FROM THE API — no filesystem, no YAML parser, no fabric.
//
// This module used to read adapters.yaml and badges/ off the disk with `node:fs`, and
// carried a comment saying SERVER ONLY that was the entire enforcement. UI2-N2 recorded how
// well that held: a single VALUE import of a pure helper into a client component pulled
// `node:fs` and `node:crypto` into the browser bundle and broke `next build`, while
// `pnpm typecheck` stayed green throughout. The previous `import type` had held by accident,
// being erased at compile time.
//
// S1.1a closes it properly rather than more carefully. Members are records now, the API owns
// them, and this file makes an HTTP call — SO THERE IS NO FILESYSTEM READ LEFT IN THIS PATH
// TO LEAK. `yaml` and `@playroom/fabric` leave this workspace's dependencies entirely, which
// is a stronger statement than a comment: the modules that could leak are not reachable.
//
// It stays server-side because the room page is a server component — the browser still never
// makes this call — but that is now a property of where it is used rather than a rule someone
// has to remember.

export interface RosterMember {
  id: string;
  /**
   * Human or agent. Carried since S1.3 because the room needs NAMES for both and CHIPS for one:
   * the roster strip shows agents (they are the members with badges to display), while the
   * transcript and the decision card have to render a human's display name.
   *
   * Before this, `loadRoster` returned agents only, so every human byline in the room rendered
   * the raw member id — `prince`, not `Prince`. The film had shown that lowercase identifier in
   * every take since S1.1a made members records, and nothing asserted it, so nothing caught it.
   * The same category error as `principal:jerry` reaching the screen, which UI2 spent a slice on.
   */
  kind: 'human' | 'agent';
  display_name: string;
  principal: string;
  /**
   * The member's granted action scope, READ FROM THEIR BADGE — not from config.
   *
   * This replaced `badge_label`, a caption in adapters.yaml that described authority
   * without being it. The chip renders the badge's own scope, so the text a viewer reads
   * and the array the evaluator checks are the same data. A member with no badge gets
   * `null` and renders NO badge text — never "unrestricted".
   */
  scope: string[] | null;
  /**
   * Actions the badge lists as protected. Shown so the chip cannot imply that a granted
   * action is freely exercisable: `pr.merge` in scope means the member may ASK, and being
   * protected means a human must sign. Reading the scope alone would make those identical.
   */
  protected_actions: string[] | null;
  /** The principal's display name. Never the identifier — see MemberChip. */
  principal_name: string | null;
  /** Which accent this member inherits from its principal. */
  accent: number | null;
  /**
   * The colour a person shares with their agents, by the same numbering as `accent`. Set for
   * people as well as agents, so a face and a tag can show who belongs with whom. `accent` stays
   * agent-only, because the chips and cards that read it mean "an agent acting for someone".
   */
  colour?: number | null;
  /**
   * The address others tag, without the `@`: `amara` for a person, `scout[amara]` for an agent.
   * Null or absent until the owner has claimed a handle.
   */
  handle?: string | null;
  /**
   * The face an agent's owner chose for it. Null or absent means nobody chose, and the agent is
   * drawn as the robot every agent starts with. Never set for a person.
   */
  face?: string | null;
  // ── THE BADGE SURFACE FIELDS (UI3-3) ────────────────────────────────────────────────
  //
  // Carried verbatim from the API. Each is `null` when the member has NO badge — which the surface
  // must render as "not disclosed", distinct from a badge that carries an EMPTY value (`[]`/`{}`),
  // which is a real fact ("nothing gated", "no limits declared"). Off and unknown are different claims.
  /** Which actions need a co-signature, and whose. Null = no badge; `{actions:[],...}` = none gated. */
  co_sign: { actions: string[]; by: string } | null;
  /** Declared per-action limits. Null = no badge. NOT enforced yet (S2.7) — declarative only. */
  limits: Record<string, number> | null;
  /** The policy version the badge was written against, or null when there is no badge. */
  policy_version: string | null;
  /** When the badge expires (ISO 8601), or null. A past instant is EXPIRED — the surface derives it. */
  expires: string | null;
  /** sha256 of the badge document (identifies WHICH document), or null. Shown truncated, copyable full. */
  badge_hash: string | null;
}

export interface Principal {
  id: string;
  display_name: string;
  accent: number;
}

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

interface ApiMember {
  id: string;
  kind: 'human' | 'agent';
  display_name: string;
  principal_id: string;
  principal_name: string;
  principal_ordinal: number;
  adapter_id: string | null;
  scope: string[] | null;
  protected_actions: string[] | null;
  co_sign: { actions: string[]; by: string } | null;
  limits: Record<string, number> | null;
  policy_version: string | null;
  expires: string | null;
  badge_hash: string | null;
  handle?: string | null;
  face?: string | null;
}

/**
 * Fetch the member records.
 *
 * `no-store`: the roster is small, read once per room render, and a cached copy would show a
 * member who has been removed. Correctness over a request that costs a millisecond on the
 * same host.
 *
 * A FAILURE HERE IS NOT SWALLOWED. If the API is unreachable the room fails to render, which
 * is the honest outcome: a room drawn with an empty roster would show agent turns with no
 * chip, no affiliation and no badge — a room that looks unchecked because a fetch failed.
 * That is RT-001's shape at the page level, and silence is exactly what it must not be.
 */
async function fetchMembers(roomId: string): Promise<ApiMember[]> {
  // THE VIEWER'S CREDENTIAL, in a header — THEIRS, not the deployment's, whenever they have one.
  //
  // The roster is scoped to members of the room (S1.2), so reading it with `PLAYROOM_WEB_TOKEN`
  // would read it AS ME. For a guest that is exactly wrong twice over: they would see a roster their
  // own membership does not entitle them to, and the per-room scoping the front door enforces would
  // be silently applied to the wrong principal — a check that passes because it was asked about
  // somebody else. A session always takes precedence, and in a built app it is the only source:
  // the deployment token is honoured under `next dev` alone (see `session.ts`).
  //
  // Server-side only: this module is imported by a server component, so the token is never
  // shipped to a browser. It is read here rather than threaded down from the page because a
  // credential passed through props is a credential that can end up serialised into HTML.
  const token = (await viewerCredential())?.token ?? '';
  const res = await fetch(`${API_URL}/rooms/${encodeURIComponent(roomId)}/members`, {
    cache: 'no-store',
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  // A 401 and a 404 both land here, deliberately un-distinguished at this layer: the room does
  // not render either way, and the API's log already says which it was. What must not happen is
  // a room drawn with an empty roster (see above).
  if (!res.ok) throw new Error(`GET /rooms/${roomId}/members failed: ${res.status}`);
  const body: unknown = await res.json();
  if (typeof body !== 'object' || body === null || !Array.isArray((body as never)['members'])) {
    throw new Error('GET /members returned no members array');
  }
  return (body as { members: ApiMember[] }).members;
}

/**
 * The principals present in THIS ROOM, in accent order.
 *
 * Derived from the members rather than fetched separately: a principal with no member is not
 * in the room, and would be a colour assigned to nobody.
 */
export async function loadPrincipals(roomId: string): Promise<Principal[]> {
  const seen = new Map<string, Principal>();
  for (const m of await fetchMembers(roomId)) {
    if (seen.has(m.principal_id)) continue;
    seen.set(m.principal_id, {
      id: m.principal_id,
      display_name: m.principal_name,
      accent: principalAccent(m.principal_ordinal),
    });
  }
  return [...seen.values()].sort((a, b) => a.accent - b.accent);
}

/**
 * Agent members, as the roster strip renders them.
 *
 * Humans are excluded for the same reason they always were: an agent chip carries a badge
 * and a human member has none to show. S1.1b, which adds human members, decides how they
 * appear — this slice must not change the strip.
 */
export async function loadRoster(roomId: string): Promise<RosterMember[]> {
  return (await fetchMembers(roomId)).map((m) => ({
    id: m.id,
    kind: m.kind,
    display_name: m.display_name,
    principal: m.principal_id,
    // A HUMAN CHIP CARRIES NO PRINCIPAL AND NO ACCENT, which is UI2's ruling unchanged. In this
    // room a human IS the principal, so "Prince · for Prince" would be tautological, and identity
    // is human-versus-agent BY SHAPE, not by colour — the accent belongs to the agents that
    // inherit it. Null renders nothing, rather than falling back to an identifier.
    principal_name: m.kind === 'agent' ? m.principal_name : null,
    accent: m.kind === 'agent' ? principalAccent(m.principal_ordinal) : null,
    colour: principalAccent(m.principal_ordinal),
    handle: m.handle ?? null,
    face: m.kind === 'agent' ? (m.face ?? null) : null,
    scope: m.scope,
    protected_actions: m.protected_actions,
    // Carried straight through — null/absent for a member with no badge, real (incl. empty) for one
    // that has it. The surface, not this mapper, decides how each renders; the mapper must not collapse
    // absent into empty here or the distinction is lost before it reaches the screen.
    co_sign: m.co_sign,
    limits: m.limits,
    policy_version: m.policy_version,
    expires: m.expires,
    badge_hash: m.badge_hash,
  }));
}

/**
 * The room's title, as its creator named it.
 *
 * The room's heading used to be its address slug, so a room called "Launch week" introduced itself
 * as `launch-week-2`. UNLIKE THE ROSTER, A FAILURE HERE IS SWALLOWED: the title is a courtesy, and a
 * room that renders under its slug is still the right room. A missing roster is a different matter,
 * because it changes what the room appears to allow.
 */
export async function loadRoomTitle(roomId: string): Promise<string> {
  try {
    const token = (await viewerCredential())?.token ?? '';
    const res = await fetch(`${API_URL}/rooms/${encodeURIComponent(roomId)}`, {
      cache: 'no-store',
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return roomId;
    const body: unknown = await res.json();
    const title = (body as { title?: unknown } | null)?.title;
    return typeof title === 'string' && title.trim() !== '' ? title : roomId;
  } catch {
    return roomId;
  }
}
