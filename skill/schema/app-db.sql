-- ai_sloth app database: one file for the whole app (e.g. ~/.local/share/ai_sloth/app.db).
-- Holds only what is shared across tasks: the board, step versions, learnings kept beyond one task.
-- Opened in write-ahead mode (PRAGMA journal_mode=WAL); all writes go through the app.

CREATE TABLE schema_version (version INTEGER NOT NULL);
INSERT INTO schema_version VALUES (3);

-- The board: one row per task. A copy of the Linear status, fetched when the board opens or Refresh is pressed.
CREATE TABLE tasks (
  id                TEXT PRIMARY KEY,          -- e.g. pla-2215, or a slug for a plain chat
  title             TEXT NOT NULL,             -- from the first message or the Linear issue
  folder            TEXT NOT NULL,             -- absolute path of the task folder
  flow              TEXT NOT NULL DEFAULT 'chat' CHECK (flow IN ('chat','feature','bug','research')),
  size              TEXT CHECK (size IN ('breeze','journey','odyssey')),   -- empty while it is a plain chat
  current_step      TEXT,                      -- step instance id in the task database
  linear_issue      TEXT,                      -- e.g. PLA-2215
  linear_status     TEXT,                      -- as Linear names it, e.g. In Progress
  linear_checked_at TEXT,                      -- when the status was last fetched
  state             TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open','archived')),
  created_at        TEXT NOT NULL,
  archived_at       TEXT                       -- purge after 30 days, checked once when the app starts
);

-- A snapshot of a step file, saved when a step instance starts and the file changed since the last snapshot.
-- Step instances point here, so editing a step file later never rewrites what past tasks ran.
CREATE TABLE step_versions (
  step_id  TEXT NOT NULL,                      -- the step file's id, e.g. implement
  version  INTEGER NOT NULL,
  hash     TEXT NOT NULL,                      -- of the file's text
  body     TEXT NOT NULL,                      -- the step file as JSON
  saved_at TEXT NOT NULL,
  PRIMARY KEY (step_id, version)
);

-- Every learning lives here. A session saves it with scope task; only the user widens it to repository or everyone.
-- Version 3 (5 Dec) is this table; db.py UPGRADES rebuilds a version 1 or 2 table.
CREATE TABLE learnings (
  id           TEXT PRIMARY KEY,               -- e.g. l-4
  scope        TEXT NOT NULL DEFAULT 'task' CHECK (scope IN ('task','repository','everyone')),
  task_id      TEXT NOT NULL,                  -- the task it was learned in, e.g. pla-2215
  repository   TEXT,                           -- the repository's remote URL when scope is repository
  body         TEXT NOT NULL,
  by           TEXT NOT NULL,                  -- session id
  from_address TEXT,                           -- what it was learned from, in that task, e.g. lint:f-12
  at           TEXT NOT NULL,                  -- when it was saved
  stopped_at   TEXT                            -- set when the user stops it; kept for history, no longer given to sessions
);
