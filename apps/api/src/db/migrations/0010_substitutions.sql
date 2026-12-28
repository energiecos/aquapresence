CREATE TABLE coach_absences (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    approval INTEGER NOT NULL,
    cancelled INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE substitutions (
    id TEXT PRIMARY KEY NOT NULL,
    absence_id TEXT NOT NULL REFERENCES coach_absences(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    candidate_id TEXT REFERENCES users(id),
    state TEXT NOT NULL DEFAULT 'open',
    declined TEXT NOT NULL DEFAULT '[]',
    UNIQUE(absence_id, session_id)
);

