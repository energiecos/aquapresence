CREATE TABLE sync_contacts (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact TEXT NOT NULL,
  pull TEXT,
  last_error TEXT,
  pushed TEXT,
  rejected INTEGER
);
