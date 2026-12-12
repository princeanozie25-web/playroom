import type { Metadata } from 'next';
import { headline, loadAttention } from '../../attention';
import { HomeScreen } from '../HomeScreen';

// ACTIVITY: what is waiting on you, what is being worked on, and what was settled in the last day.

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const view = await loadAttention().catch(() => null);
  return { title: view ? headline(view.needs_you.length) : 'Activity' };
}

export default function ActivityPage() {
  return <HomeScreen tab="activity" />;
}
