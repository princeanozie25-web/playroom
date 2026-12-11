-- 037 — HANDLES: an address that says who answers for it.
--
-- A person claims a handle (`amara`). An agent's handle sits under its owner's (`amara/scout`): the
-- agent's own part lives on the member row and is only ever shown joined to the owner's. Members have
-- always had an id and a display name; neither was an address anyone chose, and neither said whose
-- agent it was.
--
-- NOTHING IS FILLED IN HERE. A handle is claimed by the person it will name, once, and is not changed
-- afterwards — so a migration that guessed one for them would be making a permanent choice on their
-- behalf. Every existing principal and member starts with none, and everything that worked by id or
-- display name keeps working exactly as it did.
--
-- THE SHAPE IS ENFORCED HERE AS WELL AS IN THE CODE (packages/shared/src/handles.ts): 2 to 30
-- characters, lowercase letters, digits and single hyphens, starting and ending with a letter or digit.
-- The reserved words and the claim rules live in the code; the database holds the two facts it alone
-- can guarantee under concurrency — the shape, and uniqueness.

ALTER TABLE principals ADD COLUMN IF NOT EXISTS handle TEXT;
ALTER TABLE members ADD COLUMN IF NOT EXISTS handle TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'principals_handle_shape') THEN
    ALTER TABLE principals ADD CONSTRAINT principals_handle_shape
      CHECK (handle IS NULL OR (handle ~ '^[a-z0-9](-?[a-z0-9])+$' AND char_length(handle) BETWEEN 2 AND 30));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'members_handle_shape') THEN
    ALTER TABLE members ADD CONSTRAINT members_handle_shape
      CHECK (handle IS NULL OR (handle ~ '^[a-z0-9](-?[a-z0-9])+$' AND char_length(handle) BETWEEN 2 AND 30));
  END IF;
END $$;

-- One owner per handle, across Playroom.
CREATE UNIQUE INDEX IF NOT EXISTS principals_handle_uq ON principals (handle) WHERE handle IS NOT NULL;

-- One agent per name, among one owner's agents. Two owners may each have a `scout`.
CREATE UNIQUE INDEX IF NOT EXISTS members_owner_handle_uq
  ON members (principal_id, handle) WHERE handle IS NOT NULL;
