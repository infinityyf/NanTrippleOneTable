-- Bots have no user account or controller. Keep historical scores after the room changes.
UPDATE members SET ready=(seat IS NOT NULL);
CREATE TABLE room_bots(
 room TEXT NOT NULL REFERENCES rooms(id), seat INTEGER NOT NULL CHECK(seat BETWEEN 1 AND 12),
 PRIMARY KEY(room,seat)
) STRICT;
CREATE TABLE match_bots(
 match TEXT NOT NULL REFERENCES matches(id), seat INTEGER NOT NULL CHECK(seat BETWEEN 1 AND 12),
 score INTEGER, due INTEGER, ticket TEXT, failures INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(match,seat)
) STRICT;
CREATE INDEX bot_wakeup ON match_bots(due) WHERE due IS NOT NULL;
CREATE VIEW roster AS
 SELECT match,seat,uid,score FROM participants
 UNION ALL SELECT match,seat,NULL,score FROM match_bots;
CREATE TRIGGER stop_bots AFTER UPDATE OF ended ON matches WHEN NEW.ended IS NOT NULL BEGIN
 UPDATE match_bots SET due=NULL,ticket=NULL WHERE match=NEW.id;
END;
CREATE TRIGGER clear_room_bots AFTER UPDATE OF game,version,closed ON rooms BEGIN
 DELETE FROM room_bots WHERE room=NEW.id;
END;
