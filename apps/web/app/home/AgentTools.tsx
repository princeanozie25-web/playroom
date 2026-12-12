'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AGENT_FACES, AGENT_FACE_NAMES, agentFace, type AgentFace } from '@playroom/shared';
import type { MyAgent, RoomItem } from '../attention';

// YOUR AGENTS: make one, connect your own assistant to it, and put it in a room.
//
// An agent made here thinks on its owner's own assistant, which connects through Playroom's door
// for outside assistants. So creating one ends with a CONNECTION SECRET, shown once: the api keeps
// only a fingerprint of it, this component holds it in memory until the panel is closed, and it is
// never written anywhere. Lose it and you replace it, which also disconnects whatever held the old
// one.
//
// Each agent wears a robot until its owner picks it another face from a short list, here.
//
// Everything is decided by the api. This component asks and shows the answer, sentence included.

interface Secret {
  agentName: string;
  secret: string;
  expiresAt: string | null;
}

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

export function AgentTools({
  agents,
  rooms,
  doorUrl,
  canClaimHandle,
}: {
  agents: MyAgent[];
  rooms: RoomItem[];
  /** The address an outside assistant connects to. */
  doorUrl: string;
  canClaimHandle: boolean;
}) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'problem' | 'plain'; text: string } | null>(null);
  const [shown, setShown] = useState<Secret | null>(null);
  const [copied, setCopied] = useState(false);
  const [roomFor, setRoomFor] = useState<Record<string, string>>({});
  /** The agent whose faces are laid out to choose from, if any. One at a time. */
  const [facesFor, setFacesFor] = useState<string | null>(null);
  const owned = rooms.filter((r) => r.owned);

  function reveal(data: ApiAnswer, fallbackName: string): void {
    if (!data.secret) return;
    setCopied(false);
    setShown({
      agentName: data.agent?.display_name ?? fallbackName,
      secret: data.secret,
      expiresAt: data.secret_expires_at ?? null,
    });
  }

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

  const create = (e: FormEvent): Promise<void> => {
    e.preventDefault();
    return run(async () => {
      const { ok, data } = await post('/api/agents', { name });
      if (!ok) {
        setNote({ tone: 'problem', text: data.message ?? 'That agent could not be created.' });
        return;
      }
      setName('');
      reveal(data, name);
      router.refresh();
    });
  };

  const replaceSecret = (agent: MyAgent): Promise<void> =>
    run(async () => {
      const { ok, data } = await post(`/api/agents/${encodeURIComponent(agent.id)}/secret`);
      if (!ok) {
        setNote({ tone: 'problem', text: data.message ?? 'The secret could not be replaced.' });
        return;
      }
      reveal(data, agent.display_name);
    });

  const addToRoom = (agent: MyAgent): Promise<void> =>
    run(async () => {
      const roomId = roomFor[agent.id] ?? owned[0]?.id;
      if (!roomId) return;
      const { ok, data } = await post(`/api/rooms/${encodeURIComponent(roomId)}/members`, {
        member: agent.id,
      });
      const title = owned.find((r) => r.id === roomId)?.title ?? 'the room';
      setNote(
        ok
          ? {
              tone: 'plain',
              text: data.already_member
                ? `${agent.display_name} is already in ${title}.`
                : `${agent.display_name} is now in ${title}.`,
            }
          : { tone: 'problem', text: data.message ?? 'That agent could not be added.' },
      );
    });

  const chooseFace = (agent: MyAgent, face: AgentFace): Promise<void> =>
    run(async () => {
      const { ok, data } = await post(`/api/agents/${encodeURIComponent(agent.id)}/face`, { face });
      if (!ok) {
        setNote({ tone: 'problem', text: data.message ?? 'That face could not be saved.' });
        return;
      }
      setFacesFor(null);
      router.refresh();
    });

  return (
    <div className="hub-agent-tools">
      {agents.length > 0 && (
        <ul className="hub-agents">
          {agents.map((agent) => (
            <li key={agent.id} className="hub-agents__row">
              <span className="hub-agents__face" aria-hidden="true">
                {agentFace(agent.face)}
              </span>
              <div className="hub-agents__who">
                <span className="hub-agents__name">{agent.display_name}</span>
                {agent.handle ? (
                  <code className="hub-agents__handle">@{agent.handle}</code>
                ) : (
                  <span className="hub-agents__none">
                    {canClaimHandle
                      ? 'gets an address when you claim your handle'
                      : 'no address yet'}
                  </span>
                )}
              </div>
              <div className="hub-agents__acts">
                {owned.length > 0 && (
                  <>
                    <label className="sr-only" htmlFor={`room-for-${agent.id}`}>
                      Room to add {agent.display_name} to
                    </label>
                    <select
                      id={`room-for-${agent.id}`}
                      className="hub-agents__room"
                      value={roomFor[agent.id] ?? owned[0].id}
                      onChange={(e) => setRoomFor({ ...roomFor, [agent.id]: e.target.value })}
                    >
                      {owned.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="hub-agents__act"
                      disabled={busy}
                      onClick={() => void addToRoom(agent)}
                    >
                      Add to room
                    </button>
                  </>
                )}
                {agent.owner_run && (
                  <button
                    type="button"
                    className="hub-agents__act"
                    disabled={busy}
                    onClick={() => void replaceSecret(agent)}
                  >
                    New secret
                  </button>
                )}
                <button
                  type="button"
                  className="hub-agents__act"
                  aria-expanded={facesFor === agent.id}
                  aria-controls={`faces-for-${agent.id}`}
                  onClick={() => setFacesFor(facesFor === agent.id ? null : agent.id)}
                >
                  Change face
                </button>
              </div>
              {facesFor === agent.id && (
                <div
                  id={`faces-for-${agent.id}`}
                  className="hub-faces"
                  role="group"
                  aria-label={`A face for ${agent.display_name}`}
                >
                  {AGENT_FACES.map((face) => (
                    <button
                      key={face}
                      type="button"
                      className="hub-faces__choice"
                      aria-label={AGENT_FACE_NAMES[face]}
                      aria-pressed={agentFace(agent.face) === face}
                      disabled={busy}
                      onClick={() => void chooseFace(agent, face)}
                    >
                      <span aria-hidden="true">{face}</span>
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {shown && (
        <section className="hub-secret" aria-labelledby="hub-secret-title" role="status">
          <h3 id="hub-secret-title" className="hub-secret__title">
            Connect your assistant to {shown.agentName}
          </h3>
          <p className="hub-secret__lede">
            Give your own assistant this address and this secret. The secret is shown this once;
            Playroom keeps only a fingerprint of it.
          </p>
          <p className="hub-secret__label">Address</p>
          <code className="hub-secret__value">{doorUrl}</code>
          <p className="hub-secret__label">Secret</p>
          <code className="hub-secret__value hub-secret__value--secret">{shown.secret}</code>
          <div className="hub-secret__acts">
            <button
              type="button"
              className="hub-agents__act"
              onClick={() => {
                void navigator.clipboard?.writeText(shown.secret).then(() => setCopied(true));
              }}
            >
              {copied ? 'Copied' : 'Copy secret'}
            </button>
            <button type="button" className="hub-secret__done" onClick={() => setShown(null)}>
              I have saved it
            </button>
          </div>
          <p className="hub-secret__fine">
            {shown.expiresAt
              ? `It works until ${new Date(shown.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}. `
              : ''}
            Replacing it at any time disconnects whatever was using the old one.
          </p>
        </section>
      )}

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
          It runs on your own assistant, not on Playroom. It can read and speak in rooms you add it
          to. It cannot take actions that need a badge yet.
        </p>
      </form>

      {note && (
        <p
          className="hub-claim__note"
          data-pr-tone={note.tone}
          role={note.tone === 'problem' ? 'alert' : 'status'}
        >
          {note.text}
        </p>
      )}
    </div>
  );
}
