-- The automatic channel has its own trust root and anti-replay cursor.
CREATE TABLE automatic_channel (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),generation INTEGER NOT NULL,
 digest TEXT NOT NULL,checked INTEGER NOT NULL
) STRICT;
CREATE TABLE automatic_keys (
 game TEXT PRIMARY KEY,public_key TEXT NOT NULL UNIQUE
) STRICT;
CREATE TABLE automatic_requests (
 game TEXT PRIMARY KEY,issued INTEGER NOT NULL,requested INTEGER NOT NULL,
 pending INTEGER NOT NULL CHECK(pending IN (0,1))
) STRICT;
CREATE TABLE maintenance_plans (
 game TEXT PRIMARY KEY, request TEXT NOT NULL, version TEXT NOT NULL,
 previous TEXT NOT NULL, revision INTEGER NOT NULL, expires INTEGER NOT NULL,
 generation INTEGER NOT NULL, bundle TEXT NOT NULL
) STRICT;
CREATE TABLE site_maintenance (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), commit_sha TEXT NOT NULL, deadline INTEGER NOT NULL,
 expires INTEGER NOT NULL, requested INTEGER NOT NULL
) STRICT;
