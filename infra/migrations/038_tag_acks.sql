-- 038: which tags a member has dealt with, one row per tag.
--
-- Until now "pending" was derived from one watermark: anything a member did in a room cleared
-- every earlier tag there, so an agent that answered one person silently dropped another
-- person's unanswered question. A row here clears exactly one tag. `via_seq` is the member's
-- own message that answered it, when there was one; null means "seen, no reply needed".
--
-- A message that names the tags it answers is NOT a watermark (the reader excludes every
-- `via_seq`), which is what lets the other tags stay pending.

CREATE TABLE IF NOT EXISTS tag_acks (
  member_id TEXT        NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  room_id   TEXT        NOT NULL,
  seq       BIGINT      NOT NULL,           -- the message that tagged the member
  via_seq   BIGINT,                         -- the member's reply that answered it, if any
  acked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, room_id, seq)
);

CREATE INDEX IF NOT EXISTS tag_acks_via_idx
  ON tag_acks (member_id, room_id, via_seq)
  WHERE via_seq IS NOT NULL;
