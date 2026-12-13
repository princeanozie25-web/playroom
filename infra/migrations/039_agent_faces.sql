-- 039: the face an agent's owner chose for it.
--
-- Every agent is drawn as a robot unless its owner picks another face from a short list
-- (packages/shared/src/faces.ts). NULL MEANS THE ROBOT: nothing is filled in here, so every
-- existing agent gets the robot without a row being touched, and choosing the robot again
-- clears the column.
--
-- The list itself lives in the code, where it can grow without a migration. The database holds
-- the two facts it alone can guarantee: only an agent has a face, and a face is short.

ALTER TABLE members ADD COLUMN IF NOT EXISTS face TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'members_face_shape') THEN
    ALTER TABLE members ADD CONSTRAINT members_face_shape
      CHECK (face IS NULL OR (kind = 'agent' AND char_length(face) BETWEEN 1 AND 8));
  END IF;
END $$;
