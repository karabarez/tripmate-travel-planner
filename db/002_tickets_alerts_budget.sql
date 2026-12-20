-- Ticket Q&A, weather alerts / auto re-planning, and richer group budgets.

-- ---------- tickets & bookings
ALTER TABLE documents ADD COLUMN IF NOT EXISTS kind       TEXT NOT NULL DEFAULT 'other';  -- flight | train | bus | hotel | other
ALTER TABLE documents ADD COLUMN IF NOT EXISTS mime       TEXT NOT NULL DEFAULT 'application/octet-stream';
ALTER TABLE documents ADD COLUMN IF NOT EXISTS size_bytes INT  NOT NULL DEFAULT 0;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS page_count INT  NOT NULL DEFAULT 1;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS fields     JSONB NOT NULL DEFAULT '{}'::jsonb; -- PNR, terminal, check-in...
ALTER TABLE documents ADD COLUMN IF NOT EXISTS data       BYTEA;                              -- original file, for download

ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS page        INT NOT NULL DEFAULT 1;
ALTER TABLE document_chunks ADD COLUMN IF NOT EXISTS chunk_index INT NOT NULL DEFAULT 0;
-- Keyword search still works when the embedding model isn't available.
ALTER TABLE document_chunks ALTER COLUMN embedding DROP NOT NULL;
CREATE INDEX IF NOT EXISTS document_chunks_trip ON document_chunks (trip_id);

-- ---------- weather alerts and automatic re-planning
ALTER TABLE trips ADD COLUMN IF NOT EXISTS auto_replan BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS trip_alerts (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id     UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  day_index   INT  NOT NULL,
  day_date    DATE NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('rain', 'heat')),
  detail      JSONB NOT NULL DEFAULT '{}'::jsonb,  -- rain_mm, tmax, affected stops
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'handled', 'dismissed')),
  handled_by  TEXT,                                -- 'auto' or a user's name
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (trip_id, day_date, kind)
);

-- ---------- budgets and splitting
ALTER TABLE users ADD COLUMN IF NOT EXISTS upi_id TEXT;

ALTER TABLE expenses ADD COLUMN IF NOT EXISTS category   TEXT NOT NULL DEFAULT 'other';
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS split_mode TEXT NOT NULL DEFAULT 'equal';  -- equal | exact | shares
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS spent_on   DATE;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;

-- A payment between two members ("Ben paid Asha back ₹3,650"), in the trip currency.
CREATE TABLE IF NOT EXISTS settlements (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id     UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  from_user   UUID NOT NULL REFERENCES users(id),
  to_user     UUID NOT NULL REFERENCES users(id),
  amount      NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  method      TEXT NOT NULL DEFAULT 'other',      -- upi | cash | bank | other
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (from_user <> to_user)
);
