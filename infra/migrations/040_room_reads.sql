-- 040: how far each member has read in each room.
--
-- The list of rooms shows a small dot on a room where something was said after you last looked.
-- That needs one fact the log does not hold: where you last looked. One row per member per room,
-- holding the sequence number of the newest thing they have seen there. It only ever moves forward.
--
-- NOTHING IS FILLED IN. A member with no row for a room has no reading position yet, and the list
-- shows no dot for them there: a dot is a claim that something is new to you, and without a
-- position that claim would be a guess.

CREATE TABLE IF NOT EXISTS room_reads (
  member_id TEXT        NOT NULL REFERENCES members (id) ON DELETE CASCADE,
  room_id   TEXT        NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  seq       BIGINT      NOT NULL CHECK (seq >= 0),
  read_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, room_id)
);
