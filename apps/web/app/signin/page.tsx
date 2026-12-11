import type { Metadata } from 'next';
import Link from 'next/link';
import { ThemeToggle } from '../ThemeToggle';
import { SignInForm } from './SignInForm';

export const metadata: Metadata = { title: 'Sign in to Playroom' };

export default function SignInPage() {
  return (
    <main className="public-entry join-page">
      <div className="entry-shell">
        <nav className="entry-nav" aria-label="Sign in navigation">
          <Link href="/">← Back to Playroom</Link>
          <div className="entry-nav__actions">
            <ThemeToggle showLabel={false} />
            <Link href="/join">Join with a code</Link>
          </div>
        </nav>
        <SignInForm />
      </div>
    </main>
  );
}
