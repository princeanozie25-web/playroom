import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppBrand } from '../AppBrand';
import { ThemeToggle } from '../ThemeToggle';
import { headline, loadAttention } from '../attention';
import { HomeView } from './HomeView';
import { Refresher } from './Refresher';

// HOME: what needs you, what is working, what is done, across every room you are in.
//
// A server component, like the room page: the credential is read here and never reaches the
// browser. Someone with no session is sent to sign in and brought back.

export const dynamic = 'force-dynamic';

// The api's public address. The door outside assistants connect by is `/mcp` on it.
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

// THE COUNT IS IN THE TAB TITLE, so a pinned or background tab says whether to look at it.
export async function generateMetadata(): Promise<Metadata> {
  const view = await loadAttention().catch(() => null);
  if (!view) return { title: 'Home' };
  return { title: headline(view.needs_you.length) };
}

export default async function HomePage() {
  const view = await loadAttention();
  if (!view) redirect('/signin?next=/home');

  return (
    <main className="hub-page">
      <header className="hub-topbar">
        <AppBrand href="/home" />
        <ThemeToggle showLabel={false} />
      </header>
      <HomeView view={view} now={new Date()} doorUrl={`${API_URL}/mcp`} />
      <Refresher everyMs={30_000} />
    </main>
  );
}
