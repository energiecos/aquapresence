CREATE TABLE device_push (id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, endpoint TEXT NOT NULL UNIQUE, subscription TEXT NOT NULL, prefs TEXT NOT NULL, stamp TEXT NOT NULL, failures INTEGER NOT NULL DEFAULT 0, retry INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE device_locks (id TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE login_throttle (key TEXT PRIMARY KEY NOT NULL, count INTEGER NOT NULL, until INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE maintenance_log (id TEXT PRIMARY KEY NOT NULL, created_at TEXT NOT NULL, operator TEXT NOT NULL, action TEXT NOT NULL, count INTEGER NOT NULL, cutoff TEXT);
