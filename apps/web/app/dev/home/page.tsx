import { notFound } from 'next/navigation';
import type { AttentionView, RoomFace } from '../../attention';
import { HomeShell, type HomeTab } from '../../home/HomeShell';
import { HomeView } from '../../home/HomeView';
import { AgentProfile } from '../../home/AgentProfile';
import { nameOf, roomsToAdd, roomsWith } from '../../home/room-rows';
import { principalAccent } from '../../badge';

// DEV FIXTURE for the home screen, in the manner of /dev/decision-card: the layout can be looked at
// with every group populated, without building a room for each case. Dev-only; 404s in production.
// The real page at /home renders only what the API derives from the event log.

export const dynamic = 'force-dynamic';

const NOW = new Date('2026-12-11T15:00:00.000Z');
const ago = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();

const ME: RoomFace = {
  id: 'prince',
  kind: 'human',
  display_name: 'Prince',
  face: null,
  ordinal: 0,
};
const JERRY: RoomFace = {
  id: 'jerry',
  kind: 'human',
  display_name: 'Jerry',
  face: null,
  ordinal: 1,
};
const CLAUDE: RoomFace = {
  id: 'claude-main',
  kind: 'agent',
  display_name: 'Claude',
  face: null,
  ordinal: 0,
};
const SOL: RoomFace = { id: 'sol', kind: 'agent', display_name: 'Sol', face: null, ordinal: 1 };
const SCOUT: RoomFace = {
  id: 'ag-1',
  kind: 'agent',
  display_name: 'Scout',
  face: '🦊',
  ordinal: 0,
};

const FIXTURE: AttentionView = {
  member_id: 'prince',
  ordinal: 0,
  handle: 'prince',
  can_claim_handle: false,
  handles: { prince: 'prince', 'claude-main': 'claude[prince]', sol: 'sol[jerry]' },
  my_agents: [
    { id: 'claude-main', display_name: 'Claude', handle: 'claude[prince]', owner_run: false },
    { id: 'ag-1', display_name: 'Scout', handle: 'scout[prince]', face: '🦊', owner_run: true },
  ],
  can_create_agents: true,
  names: { prince: 'Prince', 'claude-main': 'Claude', sol: 'Sol', jerry: 'Jerry' },
  needs_you: [
    {
      room_id: 'launch-review',
      room_title: 'Launch review',
      decision_id: 'dec_a',
      action: 'github.comment',
      subject: 'claude-main',
      requested_by: 'claude-main',
      asked_at: ago(4),
      expires_at: ago(-23 * 60),
      effect: {
        kind: 'write',
        medium: 'github.comment',
        target: 'https://github.com/example/example/pull/41',
      },
    },
    {
      room_id: 'jerrys-room',
      room_title: 'Jerry and Prince',
      decision_id: 'dec_b',
      action: 'summon.initiate',
      subject: 'claude-main',
      requested_by: 'claude-main',
      asked_at: ago(52),
      expires_at: ago(-22 * 60),
      effect: { kind: 'summon', member: 'sol' },
    },
    {
      room_id: 'launch-review',
      room_title: 'Launch review',
      decision_id: 'dec_c',
      action: 'pr.merge',
      subject: 'claude-main',
      requested_by: 'prince',
      asked_at: ago(180),
      expires_at: ago(-21 * 60),
      effect: { kind: 'record', resource: 'repo:example/example#pr-41' },
    },
  ],
  working: [
    { room_id: 'jerrys-room', room_title: 'Jerry and Prince', member: 'sol', started_at: ago(0.4) },
  ],
  done: [
    {
      room_id: 'launch-review',
      room_title: 'Launch review',
      decision_id: 'dec_d',
      action: 'x.reply',
      resolution: 'APPROVED',
      signed_by: 'prince',
      answered_at: ago(130),
    },
    {
      room_id: 'jerrys-room',
      room_title: 'Jerry and Prince',
      decision_id: 'dec_e',
      action: 'github.comment',
      resolution: 'DENIED',
      signed_by: 'jerry',
      answered_at: ago(600),
    },
  ],
  rooms: [
    {
      id: 'mums-60th',
      title: 'Mum’s surprise 60th',
      last_activity: ago(18),
      owned: true,
      members: [ME, JERRY, CLAUDE, SOL],
      last: { seq: 41, author: 'jerry', text: 'She’s ordered six bags of compost.', at: ago(18) },
      unread: true,
    },
    {
      id: 'launch-review',
      title: 'Launch review',
      last_activity: ago(4),
      owned: true,
      members: [ME, CLAUDE, SCOUT],
      last: { seq: 12, author: 'claude-main', text: 'The new fixtures are ready.', at: ago(102) },
      unread: false,
    },
    {
      id: 'jerrys-room',
      title: 'Sunday dinner',
      last_activity: ago(0.4),
      owned: false,
      members: [JERRY, ME, SOL],
      last: { seq: 7, author: 'jerry', text: 'Is Nan coming?', at: ago(1500) },
      unread: false,
    },
    { id: 'scratch', title: 'Scratch', last_activity: null, owned: true, members: [ME] },
  ],
};

const EMPTY: AttentionView = {
  member_id: 'prince',
  ordinal: 0,
  handle: null,
  can_claim_handle: true,
  handles: {},
  my_agents: [{ id: 'claude-main', display_name: 'Claude', handle: null, owner_run: false }],
  can_create_agents: true,
  names: { prince: 'Prince' },
  needs_you: [],
  working: [],
  done: [],
  rooms: [],
};

export default async function HomeFixture({
  searchParams,
}: {
  searchParams: Promise<{ empty?: string; tab?: string; agent?: string }>;
}) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { empty, tab: asked, agent: agentId } = await searchParams;
  const tab: HomeTab = asked === 'activity' || asked === 'agents' ? asked : 'rooms';
  const view = empty ? EMPTY : FIXTURE;
  const agent = view.my_agents.find((a) => a.id === agentId);
  if (agent) {
    const accent = view.ordinal == null ? null : principalAccent(view.ordinal);
    return (
      <HomeShell view={view} tab="agents">
        <AgentProfile
          agent={agent}
          owner={{
            id: view.member_id,
            kind: 'human',
            display_name: nameOf(view, view.member_id),
            colour: accent,
          }}
          accent={accent}
          rooms={roomsWith(view, agent.id)}
          addable={roomsToAdd(view, agent.id).map((r) => ({ id: r.id, title: r.title }))}
          doorUrl="https://api.example.test/mcp"
          canClaimHandle={view.can_claim_handle}
        />
      </HomeShell>
    );
  }
  return (
    <HomeShell view={view} tab={tab}>
      <HomeView view={view} now={NOW} doorUrl="https://api.example.test/mcp" tab={tab} />
    </HomeShell>
  );
}
