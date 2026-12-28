CREATE TABLE known_devices (
  token_hash TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device TEXT,
  last_seen TEXT NOT NULL,
  erase_at TEXT,
  erased_at TEXT,
  PRIMARY KEY (user_id, token_hash)
);
--> statement-breakpoint
CREATE INDEX known_devices_token ON known_devices (token_hash);
