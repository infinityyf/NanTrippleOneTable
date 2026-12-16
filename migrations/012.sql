-- Images are normalized before storage. No login or user id in the image path.
CREATE TABLE portraits(
 uid TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 token TEXT NOT NULL UNIQUE, png BLOB NOT NULL
) STRICT;
CREATE TABLE play_time(
 match TEXT NOT NULL, uid TEXT NOT NULL,
 elapsed INTEGER NOT NULL DEFAULT 0 CHECK(elapsed>=0), mark INTEGER,
 PRIMARY KEY(match,uid),
 FOREIGN KEY(match,uid) REFERENCES participants(match,uid) ON DELETE CASCADE
) STRICT;
CREATE INDEX play_time_user ON play_time(uid);
CREATE TRIGGER stop_play_time AFTER UPDATE OF ended ON matches
WHEN OLD.ended IS NULL AND NEW.ended IS NOT NULL BEGIN
 UPDATE play_time SET elapsed=elapsed+CASE WHEN NEW.ended-mark BETWEEN 0 AND 20000 THEN NEW.ended-mark ELSE 0 END,
 mark=NULL WHERE match=NEW.id AND mark IS NOT NULL;
END;
CREATE TRIGGER reset_play_time AFTER UPDATE OF controller ON participants
WHEN OLD.controller IS NOT NEW.controller BEGIN
 UPDATE play_time SET mark=NULL WHERE match=NEW.match AND uid=NEW.uid;
END;
