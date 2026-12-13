'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AGENT_FACES, AGENT_FACE_NAMES, agentFace, type AgentFace } from '@playroom/shared';
import type { MyAgent, RoomItem } from '../attention';
import { Face, type FaceMember } from '../Face';
import { HOOK, pr } from '../hooks';
import { peopleLine } from '../room-people';
import { RoomFaces } from './RoomFaces';
import { ownerTagOf } from './room-rows';
import { SecretPanel, type ShownSecret } from './SecretPanel';

// ONE OF YOUR AGENTS, AS A CONTACT.
//
// Its face, its name and whose it is, the address it answers to, the rooms you are in together, and
// the few things you can do with it: add it to a room, change its face, and (for an agent you run
// on your own assistant) make it a new connection secret.
//
// Nothing here is invented. There is no biography, no status and no list of abilities, because the
// product holds none of those. What an agent may do in a room is that room's badge, and it is shown
// in the room.
//
// Everything is decided by the api. This component asks and shows the answer, sentence included.

interface ApiAnswer {
  message?: string;
  agent?: { display_name: string };
  secret?: string;
  secret_expires_at?: string | null;
  already_member?: boolean;
}

async function post(path: string, body?: unknown): Promise<{ ok: boolean; data: ApiAnswer }> {
  const res = await fetch(path, {
    method: 'POST',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as ApiAnswer;
  return { ok: res.ok, data };
}

export function AgentProfile({
  agent,
  owner,
  accent,
  rooms,
  addable,
  doorUrl,
  canClaimHandle,
}: {
  agent: MyAgent;
  /** The person it belongs to: the viewer. */
  owner: FaceMember;
  /** The owner's colour, which the agent's face is tinted with. */
  accent: number | null;
  /** The rooms it is in. */
  rooms: RoomItem[];
  /** The rooms it could be added to: ones its owner created that it is not in yet. */
  addable: Array<{ id: string; title: string }>;
  /** The address an outside assistant connects to. */
  doorUrl: string;
  canClaimHandle: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<'faces' | 'add' | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'problem' | 'plain'; text: string } | null>(null);
  const [shown, setShown] = useState<ShownSecret | null>(null);
  const [copied, setCopied] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const controls = useRef<HTMLDivElement>(null);
  const tag = ownerTagOf(agent.handle);
  // NO ROOM IS CHOSEN FOR YOU. Putting an agent in a conversation is the owner's choice, so the
  // button that does it stays off until they have made one.
  const room = addable.find((r) => r.id === picked);
  const ownerName = owner.display_name;

  // The faces close when you click away from them or press Escape, as any small menu does.
  useEffect(() => {
    if (open !== 'faces') return;
    const away = (e: MouseEvent): void => {
      if (controls.current && !controls.current.contains(e.target as Node)) setOpen(null);
    };
    const escape = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(null);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  async function run(work: () => Promise<void>): Promise<void> {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      await work();
    } catch {
      setNote({ tone: 'problem', text: 'Could not reach Playroom. Check your connection.' });
    }
    setBusy(false);
  }

  const chooseFace = (face: AgentFace): Promise<void> =>
    run(async () => {
      const { ok, data } = await post(`/api/agents/${encodeURIComponent(agent.id)}/face`, { face });
      if (!ok) {
        setNote({ tone: 'problem', text: data.message ?? 'That face could not be saved.' });
        return;
      }
      setOpen(null);
      router.refresh();
    });

  const addToRoom = (): Promise<void> =>
    run(async () => {
      if (!room) return;
      const { ok, data } = await post(`/api/rooms/${encodeURIComponent(room.id)}/members`, {
        member: agent.id,
      });
      if (!ok) {
        setNote({ tone: 'problem', text: data.message ?? 'That agent could not be added.' });
        return;
      }
      setNote({
        tone: 'plain',
        text: data.already_member
          ? `${agent.display_name} is already in ${room.title}.`
          : `${agent.display_name} is now in ${room.title}.`,
      });
      setOpen(null);
      setPicked(null);
      router.refresh();
    });

  const newSecret = (): Promise<void> =>
    run(async () => {
      const { ok, data } = await post(`/api/agents/${encodeURIComponent(agent.id)}/secret`);
      if (!ok || !data.secret) {
        setNote({ tone: 'problem', text: data.message ?? 'The secret could not be replaced.' });
        return;
      }
      setShown({
        agentName: data.agent?.display_name ?? agent.display_name,
        secret: data.secret,
        expiresAt: data.secret_expires_at ?? null,
      });
    });

  return (
    <article
      className="profile"
      {...pr(HOOK.agentProfile)}
      {...(accent != null ? { 'data-accent': accent } : {})}
    >
      <Link className="profile-back" href="/home/agents">
        <svg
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
          <path d="m15 6-6 6 6 6" />
        </svg>
        Agents
      </Link>

      <header className="profile-id">
        <Face
          member={{
            id: agent.id,
            kind: 'agent',
            display_name: agent.display_name,
            face: agent.face,
            accent,
          }}
          name={agent.display_name}
          size="lg"
        />
        <div className="profile-id__text">
          <h1 className="profile-name">
            {agent.display_name}
            {tag && <span className="profile-name__owner"> {tag}</span>}
          </h1>
          {agent.handle ? (
            <p className="profile-handle">
              <span className="profile-handle__at">@{agent.handle}</span>
              <button
                type="button"
                className="profile-copy"
                aria-label={copied ? 'Address copied' : `Copy the address @${agent.handle}`}
                onClick={() => {
                  void navigator.clipboard
                    ?.writeText(`@${agent.handle ?? ''}`)
                    .then(() => setCopied(true));
                }}
              >
                {copied ? (
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                    <path
                      d="m5 12.5 4.5 4.5L19 7.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                    <rect
                      x="8.5"
                      y="8.5"
                      width="11"
                      height="11"
                      rx="2.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    />
                    <path
                      d="M15.5 5.5v-.5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                )}
              </button>
            </p>
          ) : (
            <p className="profile-handle">
              <span className="profile-handle__at">
                {canClaimHandle ? 'Gets an address when you claim your handle' : 'No address yet'}
              </span>
            </p>
          )}
          <p className="profile-owner">
            <Face member={owner} name={ownerName} size="sm" />
            <span>
              {ownerName}
              {ownerName.endsWith('s') ? '’' : '’s'} agent
            </span>
          </p>
        </div>
      </header>

      <div className="profile-controls" ref={controls}>
        <div className="profile-acts">
          <button
            type="button"
            className="profile-act profile-act--main"
            aria-expanded={open === 'add'}
            aria-controls="profile-add"
            onClick={() => setOpen(open === 'add' ? null : 'add')}
          >
            Add to room
          </button>
          <button
            type="button"
            className="profile-act"
            aria-expanded={open === 'faces'}
            aria-controls="profile-faces"
            onClick={() => setOpen(open === 'faces' ? null : 'faces')}
          >
            Change face
          </button>
        </div>
        {/* IN THE FLOW OF THE PAGE, under the buttons: the faces push the rest down and cover nothing. */}
        {open === 'faces' && (
          <div
            id="profile-faces"
            className="profile-faces"
            role="group"
            aria-label={`A face for ${agent.display_name}`}
          >
            {AGENT_FACES.map((face) => (
              <button
                key={face}
                type="button"
                className="profile-faces__choice"
                aria-label={AGENT_FACE_NAMES[face]}
                aria-pressed={agentFace(agent.face) === face}
                disabled={busy}
                onClick={() => void chooseFace(face)}
              >
                <span aria-hidden="true">{face}</span>
              </button>
            ))}
          </div>
        )}

        {open === 'add' && (
          <section id="profile-add" className="profile-add" aria-labelledby="profile-add-title">
            <h2 id="profile-add-title" className="profile-add__title">
              Add {agent.display_name} to a room
            </h2>
            {addable.length === 0 ? (
              <>
                <p className="profile-add__none">
                  {rooms.length > 0
                    ? `${agent.display_name} is already in every room you started.`
                    : 'You can add an agent to a room you started. You have not started one yet.'}
                </p>
                <div className="profile-add__acts">
                  <button type="button" className="profile-act" onClick={() => setOpen(null)}>
                    Close
                  </button>
                  <Link className="profile-act profile-act--main" href="/start">
                    New room
                  </Link>
                </div>
              </>
            ) : (
              <>
                <ul className="profile-add__rooms">
                  {addable.map((r) => (
                    <li key={r.id}>
                      <label className="profile-add__room">
                        <input
                          type="radio"
                          name="profile-add-room"
                          value={r.id}
                          checked={room?.id === r.id}
                          onChange={() => setPicked(r.id)}
                        />
                        <span>{r.title}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="profile-add__acts">
                  <button type="button" className="profile-act" onClick={() => setOpen(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="profile-act profile-act--main"
                    disabled={busy || !room}
                    onClick={() => void addToRoom()}
                  >
                    Add to room
                  </button>
                </div>
              </>
            )}
          </section>
        )}
      </div>

      {note && (
        <p
          className="profile-note"
          data-pr-tone={note.tone}
          role={note.tone === 'problem' ? 'alert' : 'status'}
        >
          {note.text}
        </p>
      )}

      <section className="profile-section" aria-labelledby="profile-rooms-title">
        <h2 id="profile-rooms-title" className="profile-section__title">
          Rooms
        </h2>
        {rooms.length === 0 ? (
          <p className="profile-empty">{agent.display_name} is not in a room yet.</p>
        ) : (
          <ul className="profile-rooms">
            {rooms.map((r) => (
              <li key={r.id}>
                <Link className="profile-room" href={`/r/${r.id}`}>
                  <RoomFaces members={r.members ?? []} />
                  <span className="profile-room__text">
                    <span className="profile-room__title">{r.title}</span>
                    <span className="profile-room__count">{peopleLine(r.members ?? [])}</span>
                  </span>
                  <svg
                    className="profile-room__chevron"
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
            ))}
          </ul>
        )}
      </section>

      {/* ONLY FOR AN AGENT ITS OWNER RUNS. One hosted here has no secret to replace. */}
      {agent.owner_run && (
        <section className="profile-section" aria-labelledby="profile-connection-title">
          <h2 id="profile-connection-title" className="profile-section__title">
            Connection
          </h2>
          <p className="profile-connection">{agent.display_name} runs on your own assistant.</p>
          <details className="profile-secret">
            <summary className="profile-secret__summary">
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="8" cy="15" r="4" />
                <path d="m11 12 8.5-8.5M16 7l2.5 2.5M13.5 9.5l2 2" />
              </svg>
              <span>New secret</span>
              <svg
                className="profile-secret__chevron"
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
            </summary>
            <div className="profile-secret__body">
              <p>Keep this secret between you and your assistant. You’ll only see it once.</p>
              <p className="profile-secret__warn">
                Making a new one disconnects the assistant that is using the old one, until you give
                it the new one.
              </p>
              <button
                type="button"
                className="profile-act"
                disabled={busy}
                onClick={() => void newSecret()}
              >
                Make a new secret
              </button>
            </div>
          </details>
          {shown && <SecretPanel shown={shown} doorUrl={doorUrl} onDone={() => setShown(null)} />}
        </section>
      )}
    </article>
  );
}
