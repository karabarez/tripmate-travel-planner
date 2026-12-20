-- TripMate schema. Runs once on a fresh Postgres (pgvector image) database.
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email         TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE trips (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title        TEXT NOT NULL,
  destination  TEXT NOT NULL,
  dest_lat     DOUBLE PRECISION,
  dest_lng     DOUBLE PRECISION,
  start_date   DATE NOT NULL,
  end_date     DATE NOT NULL,
  pace         TEXT NOT NULL DEFAULT 'balanced' CHECK (pace IN ('relaxed', 'balanced', 'packed')),
  budget       NUMERIC(12,2),
  currency     CHAR(3) NOT NULL DEFAULT 'INR',
  constraints  JSONB NOT NULL DEFAULT '{}'::jsonb,   -- dietary, accessibility, interests
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);

-- RBAC: owner / editor / viewer
CREATE TABLE trip_members (
  trip_id   UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trip_id, user_id)
);

CREATE TABLE stops (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id       UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  day_index     INT NOT NULL,            -- 0-based day of trip
  position      INT NOT NULL,            -- order within the day
  name          TEXT NOT NULL,
  category      TEXT NOT NULL DEFAULT 'sight',
  lat           DOUBLE PRECISION NOT NULL,
  lng           DOUBLE PRECISION NOT NULL,
  indoor        BOOLEAN NOT NULL DEFAULT false,
  duration_min  INT NOT NULL DEFAULT 60,
  opens_at      TIME,
  closes_at     TIME,
  start_time    TIME,                    -- computed by scheduler
  status        TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('proposed', 'planned', 'skipped')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX stops_trip_day ON stops (trip_id, day_index, position);

-- Swipe-to-vote on proposed stops
CREATE TABLE stop_votes (
  stop_id  UUID NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
  user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vote     SMALLINT NOT NULL CHECK (vote IN (-1, 1)),
  PRIMARY KEY (stop_id, user_id)
);

-- Immutable activity log: no UPDATE/DELETE allowed
CREATE TABLE activity_log (
  id         BIGSERIAL PRIMARY KEY,
  trip_id    UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  action     TEXT NOT NULL,
  detail     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION forbid_log_mutation() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM trips WHERE id = OLD.trip_id) THEN
    RETURN OLD;  -- allow cascade when the whole trip is deleted
  END IF;
  RAISE EXCEPTION 'activity_log is append-only';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER activity_log_immutable BEFORE UPDATE OR DELETE ON activity_log
  FOR EACH ROW EXECUTE FUNCTION forbid_log_mutation();

CREATE TABLE expenses (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id     UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  paid_by     UUID NOT NULL REFERENCES users(id),
  description TEXT NOT NULL,
  amount      NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  currency    CHAR(3) NOT NULL,
  fx_rate     NUMERIC(14,6) NOT NULL DEFAULT 1,  -- to trip currency, frozen at log time
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE expense_shares (
  expense_id UUID NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES users(id),
  share      NUMERIC(12,2) NOT NULL,             -- in expense currency
  PRIMARY KEY (expense_id, user_id)
);

CREATE TABLE packing_items (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id     UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  label       TEXT NOT NULL,
  category    TEXT NOT NULL DEFAULT 'general',
  assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
  done        BOOLEAN NOT NULL DEFAULT false
);

-- Ticket RAG: uploaded docs chunked + embedded
CREATE TABLE documents (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id     UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  filename    TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE document_chunks (
  id          BIGSERIAL PRIMARY KEY,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  trip_id     UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  content     TEXT NOT NULL,
  embedding   vector(384) NOT NULL
);
CREATE INDEX document_chunks_embedding ON document_chunks USING hnsw (embedding vector_cosine_ops);
