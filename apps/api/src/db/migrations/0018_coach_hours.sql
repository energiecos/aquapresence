CREATE TABLE coach_hours (
 coach_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 season_id TEXT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
 revision TEXT NOT NULL, payload TEXT NOT NULL,
 PRIMARY KEY(coach_id,season_id)
);

