import { notFound } from 'next/navigation';
import { AppBrand } from '../../AppBrand';
import { ThemeToggle } from '../../ThemeToggle';
import type { AttentionView } from '../../attention';
import { HomeView } from '../../home/HomeView';

// DEV FIXTURE for the home screen, in the manner of /dev/decision-card: the layout can be looked at
// with every group populated, without building a room for each case. Dev-only; 404s in production.
// The real page at /home renders only what the API derives from the event log.

export const dynamic = 'force-dynamic';

const NOW = new Date('2026-12-11T15:00:00.000Z');
const ago = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();

const FIXTURE: AttentionView = {
  member_id: 'prince',
  handle: 'prince',
  can_claim_handle: false,
  handles: { prince: 'prince', 'claude-main': 'claude[prince]', sol: 'sol[jerry]' },
  my_agents: [
    { id: 'claude-main', display_name: 'Claude', handle: 'prince/claude', owner_run: false },
    { id: 'ag-1', display_name: 'Scout', handle: 'prince/scout', owner_run: true },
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
    { id: 'launch-review', title: 'Launch review', last_activity: ago(4), owned: true },
    { id: 'jerrys-room', title: 'Jerry and Prince', last_activity: ago(0.4), owned: false },
    { id: 'scratch', title: 'Scratch', last_activity: null, owned: true },
  ],
};

const EMPTY: AttentionView = {
  member_id: 'prince',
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
  searchParams: Promise<{ empty?: string }>;
}) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { empty } = await searchParams;
  return (
    <main className="hub-page">
      <header className="hub-topbar">
        <AppBrand href="/home" />
        <ThemeToggle showLabel={false} />
      </header>
      <HomeView view={empty ? EMPTY : FIXTURE} now={NOW} doorUrl="https://api.example.test/mcp" />
    </main>
  );
}
