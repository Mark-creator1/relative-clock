CREATE TABLE shared_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CHECK (revision > 0),
  envelope TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
