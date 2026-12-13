import { redirect } from 'next/navigation';
import { loadAttention } from '../attention';
import { HomeShell, type HomeTab } from './HomeShell';
import { HomeView } from './HomeView';
import { Refresher } from './Refresher';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
const PATH: Record<HomeTab, string> = {
  rooms: '/home',
  activity: '/home/activity',
  agents: '/home/agents',
};

/** One of the three signed-in places, inside the frame they share. Sends a stranger to sign in. */
export async function HomeScreen({ tab }: { tab: HomeTab }) {
  const view = await loadAttention();
  if (!view) redirect(`/signin?next=${PATH[tab]}`);
  return (
    <HomeShell view={view} tab={tab}>
      <HomeView view={view} now={new Date()} doorUrl={`${API_URL}/mcp`} tab={tab} />
      <Refresher everyMs={30_000} />
    </HomeShell>
  );
}
