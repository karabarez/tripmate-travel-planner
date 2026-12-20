-- Packing list: shared group items vs. personal items, and editing.
--   shared   = one item for the whole group, brought by `assigned_to`; one `done` tick.
--   personal = everyone packs their own; each person's tick is a row in packing_checks.
ALTER TABLE packing_items
  ADD COLUMN shared     BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN source     TEXT NOT NULL DEFAULT 'custom' CHECK (source IN ('suggested', 'custom')),
  ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Lists made before this change: assigned items were the shared ones; all came from suggestions.
UPDATE packing_items SET shared = (assigned_to IS NOT NULL), source = 'suggested';

CREATE TABLE packing_checks (
  item_id UUID NOT NULL REFERENCES packing_items(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, user_id)
);

-- Old lists had one tick for everyone: keep a ticked personal item ticked for every member.
INSERT INTO packing_checks (item_id, user_id)
  SELECT p.id, m.user_id FROM packing_items p JOIN trip_members m ON m.trip_id = p.trip_id
  WHERE p.done AND NOT p.shared;
UPDATE packing_items SET done = false WHERE NOT shared;

CREATE INDEX packing_items_trip ON packing_items (trip_id);
