-- One cloud copy of the caller's saved game, so another laptop can take over.
CREATE TABLE bingo_game_backup (
 id INTEGER PRIMARY KEY CHECK (id=1),
 rev BIGINT NOT NULL,
 device TEXT NOT NULL,
 data JSONB NOT NULL,
 saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
