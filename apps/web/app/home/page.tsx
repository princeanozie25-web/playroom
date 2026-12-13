import type { Metadata } from 'next';
import { headline, loadAttention } from '../attention';
import { HomeScreen } from './HomeScreen';

// ROOMS IS WHERE YOU LAND. The first thing after signing in is the conversations you can go back
// to, as in any messaging app. What is waiting on your signature is one tab away under Activity,
// and is also marked on the room it belongs to.

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const view = await loadAttention().catch(() => null);
  if (!view) return { title: 'Rooms' };
  // The tab's title still says when something is waiting, so it can be seen from another tab.
  return { title: view.needs_you.length > 0 ? headline(view.needs_you.length) : 'Rooms' };
}

export default function HomePage() {
  return <HomeScreen tab="rooms" />;
}
