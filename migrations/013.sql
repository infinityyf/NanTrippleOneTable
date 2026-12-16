-- Per-game read-only log keys (separate from release signing keys) and temporary
-- auto-expiring client remote log level overrides.
CREATE TABLE log_keys(
  game TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  created INTEGER NOT NULL
) STRICT;

CREATE TABLE log_overrides(
  game TEXT PRIMARY KEY,
  level TEXT NOT NULL CHECK(level IN ('info', 'warn')),
  expires INTEGER NOT NULL,
  updated INTEGER NOT NULL
) STRICT;
