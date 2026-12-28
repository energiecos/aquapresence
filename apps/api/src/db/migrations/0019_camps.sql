CREATE TABLE camps (
 group_id TEXT PRIMARY KEY NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
 season_id TEXT NOT NULL REFERENCES seasons(id),
 start_date TEXT NOT NULL, end_date TEXT NOT NULL
);

