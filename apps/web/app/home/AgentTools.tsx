'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { MyAgent } from '../attention';
import { Face } from '../Face';
import { ownerTagOf } from './room-rows';
import { SecretPanel, type ShownSecret } from './SecretPanel';

// YOUR AGENTS: the ones you have, and the place to make another.
//
// Each row opens that agent's own page, which is where its face is changed, where it is added to a
// room and where its connection secret is replaced. This list only names them.
//
// An agent made here thinks on its owner's own assistant, which connects through Playroom's door
// for outside assistants. So creating one ends with a CONNECTION SECRET, shown once (SecretPanel).
//
// Everything is decided by the api. This component asks and shows the answer, sentence included.

interface ApiAnswer {
  message?: string;
  agent?: { display_name: string };
  secret?: string;
  secret_expires_at?: string | null;
}

export function AgentTools({
  agents,
  accent,
  doorUrl,
  canClaimHandle,
}: {
  agents: MyAgent[];
  /** The viewer's own colour, which their agents' faces are tinted with. */
  accent: number | null;
  /** The address an outside assistant connects to. */
  doorUrl: string;
  canClaimHandle: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState<ShownSecret | null>(null);

  async function create(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch('/api/agents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name }),
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as ApiAnswer;
      if (!res.ok) {
        setProblem(data.message ?? 'That agent could not be created.');
      } else {
        if (data.secret) {
          setShown({
            agentName: data.agent?.display_name ?? name,
            secret: data.secret,
            expiresAt: data.secret_expires_at ?? null,
          });
        }
        setName('');
        router.refresh();
      }
    } catch {
      setProblem('Could not reach Playroom. Check your connection.');
    }
    setBusy(false);
  }

  return (
    <div className="hub-agent-tools">
      {agents.length > 0 && (
        <ul className="hub-agents hub-agents--open">
          {agents.map((agent) => {
            const tag = ownerTagOf(agent.handle);
            return (
              <li key={agent.id} className="hub-agents__row">
                <Link
                  className="hub-agents__open"
                  href={`/home/agents/${encodeURIComponent(agent.id)}`}
                >
                  <Face
                    member={{
                      id: agent.id,
                      kind: 'agent',
                      display_name: agent.display_name,
                      face: agent.face,
                      accent,
                    }}
                    name={agent.display_name}
                  />
                  <span
                    className="hub-agents__text"
                    {...(accent != null ? { 'data-accent': accent } : {})}
                  >
                    <span className="hub-agents__name">
                      {agent.display_name}
                      {tag && <span className="chip-owner"> {tag}</span>}
                    </span>
                    {agent.handle ? (
                      <span className="hub-agents__at">@{agent.handle}</span>
                    ) : (
                      <span className="hub-agents__at">
                        {canClaimHandle
                          ? 'Gets an address when you claim your handle'
                          : 'No address yet'}
                      </span>
                    )}
                  </span>
                  <svg
                    className="hub-agents__chevron"
                    viewBox="0 0 24 24"
                    width="18"
                    height="18"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m9 6 6 6-6 6" />
                  </svg>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {shown && <SecretPanel shown={shown} doorUrl={doorUrl} onDone={() => setShown(null)} />}

      <form className="hub-create-agent" onSubmit={(e) => void create(e)}>
        <label className="hub-create-agent__label" htmlFor="hub-agent-name">
          Create an agent
        </label>
        <div className="hub-claim__row">
          <input
            id="hub-agent-name"
            className="hub-claim__input hub-create-agent__input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Its name"
            maxLength={24}
            autoComplete="off"
            spellCheck={false}
          />
          <button className="hub-claim__go" type="submit" disabled={busy || name.trim().length < 2}>
            {busy ? 'Working…' : 'Create'}
          </button>
        </div>
        <p className="hub-create-agent__fine">
          It runs on your own assistant, not on Playroom. It can read and speak in the rooms you add
          it to. It cannot do anything else yet, such as sending an email or a post.
        </p>
      </form>

      {problem && (
        <p className="hub-claim__note" data-pr-tone="problem" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}
