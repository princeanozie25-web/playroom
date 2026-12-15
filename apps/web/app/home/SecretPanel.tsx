'use client';

import { useState } from 'react';

// A CONNECTION SECRET, SHOWN ONCE.
//
// The api keeps only a fingerprint of it. Whoever shows this panel holds the secret in memory until
// the panel is closed, and it is never written anywhere. Lose it and you make a new one, which also
// disconnects whatever held the old one.

export interface ShownSecret {
  agentName: string;
  secret: string;
  expiresAt: string | null;
}

export function SecretPanel({
  shown,
  doorUrl,
  onDone,
}: {
  shown: ShownSecret;
  /** The address an outside assistant connects to. */
  doorUrl: string;
  onDone: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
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
        <button type="button" className="hub-secret__done" onClick={onDone}>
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
  );
}
