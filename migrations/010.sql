-- Only the current match in a room can route voice. No media or connection log.
CREATE TABLE room_voice(
 room TEXT PRIMARY KEY REFERENCES rooms(id),
 match TEXT NOT NULL UNIQUE REFERENCES matches(id),
 policy TEXT NOT NULL CHECK(json_valid(policy))
) STRICT;
CREATE TRIGGER clear_previous_voice AFTER INSERT ON matches BEGIN
 DELETE FROM room_voice WHERE room=NEW.room;
END;
CREATE TRIGGER clear_closed_voice AFTER UPDATE OF closed ON rooms WHEN NEW.closed IS NOT NULL BEGIN
 DELETE FROM room_voice WHERE room=NEW.id;
END;

-- Site-wide prepaid traffic, in bytes. No identities or sound data.
CREATE TABLE voice_budget(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 day TEXT NOT NULL, today INTEGER NOT NULL, month TEXT NOT NULL, monthly INTEGER NOT NULL
) STRICT;
INSERT INTO voice_budget VALUES(1,'',0,'',0);
