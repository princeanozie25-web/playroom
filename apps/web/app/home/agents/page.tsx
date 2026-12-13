import type { Metadata } from 'next';
import { HomeScreen } from '../HomeScreen';

// AGENTS: the assistants you have brought, and the place to bring another.

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Agents' };

export default function AgentsPage() {
  return <HomeScreen tab="agents" />;
}
