CREATE TABLE watch_settings (
 id INTEGER PRIMARY KEY NOT NULL CHECK(id=1),
 revision TEXT NOT NULL, payload TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE watch_contacts (
 swimmer_id TEXT NOT NULL REFERENCES swimmers(id) ON DELETE CASCADE,
 group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
 season_id TEXT NOT NULL REFERENCES seasons(id) ON DELETE CASCADE,
 revision TEXT NOT NULL, state TEXT NOT NULL, contacted TEXT, next_date TEXT,
 last_absence TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY(swimmer_id,group_id,season_id)
);

