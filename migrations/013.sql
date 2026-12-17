-- Only the display preference is persistent. Transport liveness stays in the host.
CREATE TABLE offline_users(
 uid TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
) STRICT;
CREATE INDEX friends_recipient ON friends(recipient);
