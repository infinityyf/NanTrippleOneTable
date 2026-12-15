-- Legacy actions and receipts have no timestamps. Give open rooms one grace period.
ALTER TABLE rooms ADD COLUMN last_activity INTEGER NOT NULL DEFAULT 0;
ALTER TABLE rooms ADD COLUMN presence_due INTEGER;
UPDATE rooms SET last_activity=CAST(unixepoch('subsec')*1000 AS INTEGER) WHERE closed IS NULL;
CREATE INDEX idle_rooms ON rooms(last_activity) WHERE closed IS NULL;
CREATE INDEX presence_checks ON rooms(presence_due) WHERE closed IS NULL AND presence_due IS NOT NULL;

-- Closed rooms retain their identities for history, but no longer reserve a six-digit code.
UPDATE rooms SET code='closed:'||id WHERE closed IS NOT NULL;
CREATE INDEX room_matches ON matches(room,id);
CREATE TABLE room_expirations(
 uid TEXT PRIMARY KEY REFERENCES users(id), room TEXT NOT NULL REFERENCES rooms(id)
) STRICT;

-- Presence is edge-triggered. A zero seen value denotes an open socket on this host.
CREATE INDEX connected_members ON members(seen) WHERE seen=0;
CREATE TRIGGER presence_changed AFTER UPDATE OF seen ON members BEGIN
 UPDATE rooms SET presence_due=0 WHERE id=NEW.room AND closed IS NULL;
END;
CREATE INDEX sessions_expiry ON sessions(expires);
CREATE INDEX invites_expiry ON invites(expires);
CREATE INDEX invites_spent ON invites(remaining) WHERE remaining=0;
CREATE INDEX invites_target ON invites(target);
CREATE INDEX requests_expiry ON requests(expires);
CREATE INDEX requests_user ON requests(uid);
