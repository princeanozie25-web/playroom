import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { loadAttention } from '../../../attention';
import { principalAccent } from '../../../badge';
import { AgentProfile } from '../../AgentProfile';
import { HomeShell } from '../../HomeShell';
import { Refresher } from '../../Refresher';
import { nameOf, roomsToAdd, roomsWith } from '../../room-rows';

// ONE OF YOUR AGENTS. Reached from Agents, and only ever for an agent that is the viewer's own:
// anyone else's, or one that does not exist, gets the same "not found".

export const dynamic = 'force-dynamic';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const view = await loadAttention().catch(() => null);
  const agent = view?.my_agents.find((a) => a.id === id);
  return { title: agent ? agent.display_name : 'Agents' };
}

export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await loadAttention();
  if (!view) redirect('/signin?next=/home/agents');
  const agent = view.my_agents.find((a) => a.id === id);
  if (!agent) notFound();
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
        doorUrl={`${API_URL}/mcp`}
        canClaimHandle={view.can_claim_handle}
      />
      <Refresher everyMs={30_000} />
    </HomeShell>
  );
}
