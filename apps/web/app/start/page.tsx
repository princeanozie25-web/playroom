import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { viewerCredential } from '../session';
import { ThemeToggle } from '../ThemeToggle';
import { CreateRoomForm } from './CreateRoomForm';

export const metadata: Metadata = { title: 'Create a Playroom room' };

// Read per request: whether to show the form depends on who is asking.
export const dynamic = 'force-dynamic';

export default async function StartPage() {
  // SIGN IN FIRST. Creating a room needs a credential, and the form used to find that out only
  // after someone had named their room: it sent them to sign in and brought them back to an empty
  // form. The form keeps its own check for a session that ends while the page is open.
  if (!(await viewerCredential())) redirect('/signin?next=/start');

  return (
    <main className="public-entry start-page">
      <div className="entry-shell">
        <nav className="entry-nav" aria-label="Create room navigation">
          <Link href="/">← Back to Playroom</Link>
          <div className="entry-nav__actions">
            <ThemeToggle showLabel={false} />
            <Link href="/join">Join a room</Link>
          </div>
        </nav>
        <CreateRoomForm />
      </div>
    </main>
  );
}
