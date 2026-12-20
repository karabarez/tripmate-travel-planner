-- 004: trip photo album, invite links, and notes on stops.

-- ---------- notes on a stop (tips from the planner, or the group's own notes)
ALTER TABLE stops ADD COLUMN IF NOT EXISTS notes TEXT;

-- ---------- photo album
-- Every member can add photos (memories aren't only the planners' job). Images are shrunk
-- in the browser first; the server checks the real file type from its first bytes.
-- Stored in Postgres to keep the project to one database. A bigger deployment would put
-- the bytes in object storage (S3 or similar) and keep only the metadata here.
CREATE TABLE IF NOT EXISTS trip_photos (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id      UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  uploaded_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  day_index    INT,                                 -- null = not tied to a day
  caption      TEXT NOT NULL DEFAULT '',
  mime         TEXT NOT NULL,
  width        INT,
  height       INT,
  size_bytes   INT NOT NULL,
  taken_at     TIMESTAMPTZ,
  data         BYTEA NOT NULL,
  thumb        BYTEA NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trip_photos_trip ON trip_photos (trip_id, day_index, created_at);

-- ---------- invite links
-- Only a SHA-256 hash of the token is stored, like a password: a database leak
-- doesn't leak working links. Links expire, have a use limit, and can be revoked.
CREATE TABLE IF NOT EXISTS trip_invites (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id     UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  role        TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  max_uses    INT NOT NULL DEFAULT 10 CHECK (max_uses BETWEEN 1 AND 50),
  uses        INT NOT NULL DEFAULT 0,
  expires_at  TIMESTAMPTZ NOT NULL,
  revoked_at  TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trip_invites_trip ON trip_invites (trip_id);
