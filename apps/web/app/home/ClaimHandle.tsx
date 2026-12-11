'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  HANDLE_MAX_CHARS,
  handlePartFrom,
  handlePartProblem,
  handleProblemSentence,
} from '@playroom/shared';

// CLAIM YOUR HANDLE: the one choice on this screen that cannot be taken back, so it is said twice —
// once in the note, once on the button, which names the exact handle being claimed.
//
// The rules are checked here as the person types, with the same functions the api enforces with, so
// the sentence under the box is the sentence the api would send. The api still decides: this form
// cannot claim anything the api would refuse, and "already taken" is only ever the api's answer.

export function ClaimHandle({ agents }: { agents: Array<{ id: string; display_name: string }> }) {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const wanted = value.trim().toLowerCase().replace(/^@/, '');
  const problem = wanted === '' ? null : handlePartProblem(wanted);
  const ready = wanted !== '' && problem === null;
  // What the first agent's address would look like, as an example. The api settles the real ones
  // (two agents with the same name cannot share a part), so this is shown as an example only.
  const example = agents.map((a) => handlePartFrom(a.display_name)).find((p) => p !== null);

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setRefusal(null);
    try {
      const res = await fetch('/api/handle', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ handle: wanted }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { message?: string };
        setRefusal(body.message ?? 'That handle could not be claimed.');
        setBusy(false);
        return;
      }
      router.refresh();
    } catch {
      setRefusal('Could not reach Playroom. Check your connection and try again.');
      setBusy(false);
    }
  }

  const note = problem ? handleProblemSentence(problem) : refusal;

  return (
    <form className="hub-claim" onSubmit={submit} aria-describedby="hub-claim-note">
      <h2 className="hub-claim__title">Claim your handle</h2>
      <p className="hub-claim__lede">
        It is how people tag you, and your agents carry it after their name
        {ready && example ? (
          <>
            , for example{' '}
            <code>
              @{example}[{wanted}]
            </code>
          </>
        ) : null}
        .
      </p>
      <div className="hub-claim__row">
        <label className="sr-only" htmlFor="hub-claim-input">
          Your handle
        </label>
        <span className="hub-claim__at" aria-hidden="true">
          @
        </span>
        <input
          id="hub-claim-input"
          className="hub-claim__input"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setRefusal(null);
          }}
          placeholder="yourname"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="off"
          maxLength={HANDLE_MAX_CHARS + 1}
          aria-invalid={problem !== null}
        />
        <button className="hub-claim__go" type="submit" disabled={!ready || busy}>
          {busy ? 'Claiming…' : ready ? `Claim @${wanted}` : 'Claim'}
        </button>
      </div>
      <p
        id="hub-claim-note"
        className="hub-claim__note"
        data-pr-tone={note ? 'problem' : 'plain'}
        role={note ? 'alert' : undefined}
      >
        {note ?? 'Lowercase letters, numbers and hyphens. It cannot be changed later.'}
      </p>
    </form>
  );
}
