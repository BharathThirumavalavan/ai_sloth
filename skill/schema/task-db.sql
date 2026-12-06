-- ai_sloth task database: one file per task, at <task folder>/ai_sloth.db (outside every repository, so no diff shows it).
-- Lean on purpose: pointers, not copies. A session's full history stays in the harness's own transcript file;
-- a document's text stays in its markdown file. Opened in write-ahead mode; all writes go through the app's tools,
-- which take the task from the calling session, never from the tool's input.
-- Every record has an address (schema/address.json).

CREATE TABLE schema_version (version INTEGER NOT NULL);
INSERT INTO schema_version VALUES (1);

-- Task: one row.
CREATE TABLE task (
  id      TEXT PRIMARY KEY,
  request TEXT NOT NULL,                       -- the user's exact words that started it
  flow    TEXT NOT NULL DEFAULT 'chat' CHECK (flow IN ('chat','feature','bug','research')),
  size    TEXT CHECK (size IN ('breeze','journey','odyssey'))
);

-- Steps: the task's step instances, in order. address step:<id>
CREATE TABLE steps (
  id           TEXT PRIMARY KEY,               -- e.g. si-3
  step_id      TEXT NOT NULL,                  -- the step file, e.g. implement
  step_version INTEGER NOT NULL,               -- app database step_versions.version
  position     INTEGER NOT NULL,
  status       TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','running','done','skipped')),
  session_id   TEXT,                           -- the main session running it (sessions.id)
  model        TEXT,                           -- copied from the step file at start; the user may change it per instance
  effort       TEXT,
  doing_now    TEXT,                           -- the one line the window shows while it runs
  handoff_doc  TEXT,                           -- docs.slug of its handoff
  started_at   TEXT,
  ended_at     TEXT
);

-- Sessions: every session and helper agent, as a tree. address session:<id>
CREATE TABLE sessions (
  id              TEXT PRIMARY KEY,            -- the harness's session or helper id
  step            TEXT REFERENCES steps(id),
  kind            TEXT NOT NULL CHECK (kind IN ('chat','builder','tester','helper')),
  parent          TEXT REFERENCES sessions(id),-- set for a helper: the session that started it
  brief           TEXT,                        -- a helper's task, as it was given
  transcript_path TEXT,                        -- where the harness keeps the full history (pointer only)
  started_at      TEXT NOT NULL,
  ended_at        TEXT
);

-- Files each step changed, recorded by the harness's after-tool hook (covers the terminal too).
CREATE TABLE step_files (
  step       TEXT NOT NULL REFERENCES steps(id),
  repository TEXT NOT NULL,                    -- folder name inside the task folder, e.g. frontend
  path       TEXT NOT NULL,
  PRIMARY KEY (step, repository, path)
);

-- Docs: documents, reports, plans and handoffs; the text is the markdown file at path. address doc:<slug>[#heading]
CREATE TABLE docs (
  slug       TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('doc','report','plan','handoff')),
  path       TEXT NOT NULL,                    -- relative to the task folder, e.g. docs/plan.md
  summary    TEXT NOT NULL DEFAULT '',         -- one line the docs list shows
  by         TEXT NOT NULL,                    -- 'user' or a session id
  at         TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT
);

-- Notes: the task's own notes, task-wide or on one line of a file. address note:<id>
CREATE TABLE notes (
  id     TEXT PRIMARY KEY,                     -- e.g. n4
  body   TEXT NOT NULL,
  by     TEXT NOT NULL,                        -- 'user' or a session id
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','deleted')),
  file   TEXT,                                 -- relative to the task folder; set together with line
  line   INTEGER,
  at     TEXT NOT NULL
);

-- Comments: on a document, a diff or file line, or a progress item; review findings are comments with a level.
-- address comment:<id>. A new user comment is delivered to the chat session at its next turn, with its id.
-- A review finding (user, 5 Dec): Reply saves the user's answer as a draft (status replied); Resolve with comment sends
-- one now; Submit review sends every drafted reply to the chat at once and resolves them; Close saves closed, nothing
-- else changes. Open findings stay open next round. The window always shows each comment's status.
CREATE TABLE comments (
  id              TEXT PRIMARY KEY,            -- e.g. c-17
  target          TEXT NOT NULL,               -- an address, e.g. doc:plan#slices or file:backend/auth.ts#L12
  by              TEXT NOT NULL,               -- 'user' or a session id
  body            TEXT NOT NULL,
  level           TEXT CHECK (level IN ('critical','major','minor','good-to-have')),  -- review findings only
  review_round    INTEGER,                     -- review findings only: 1 for the first review, 2 for the next
  status          TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','replied','resolved','closed')),
  resolve_note    TEXT,                        -- the user's answer: a draft while replied, sent to the chat when resolved
  delivered_at    TEXT,                        -- when the chat session received it; empty = not received yet
  delivered_to    TEXT,                        -- session id it was sent to
  at              TEXT NOT NULL,
  resolved_by     TEXT,
  resolved_at     TEXT
);

-- Progress: the "where we are" list. address progress:<id>
CREATE TABLE progress (
  id         TEXT PRIMARY KEY,                 -- e.g. p-8
  step       TEXT REFERENCES steps(id),
  kind       TEXT NOT NULL CHECK (kind IN ('case','slice','plan-item')),
  title      TEXT NOT NULL,                    -- in the user's words
  state      TEXT NOT NULL DEFAULT 'todo' CHECK (state IN ('todo','doing','done','changed','dropped','assumed')),
  note       TEXT,                             -- e.g. 'Plan said X, I did Y because Z'
  slice      TEXT REFERENCES progress(id),     -- a case's slice
  seen       INTEGER NOT NULL DEFAULT 0,       -- 0 until the user has looked; the window highlights unseen rows
  updated_at TEXT NOT NULL
);

-- Test evidence for a case: points to files, does not copy them.
CREATE TABLE evidence (
  id       TEXT PRIMARY KEY,
  progress TEXT NOT NULL REFERENCES progress(id),
  kind     TEXT NOT NULL CHECK (kind IN ('request','response','screenshot','log')),
  path     TEXT NOT NULL,                      -- relative to the task folder
  passed   INTEGER,                            -- 1 passed, 0 failed, empty not judged
  by       TEXT NOT NULL,
  at       TEXT NOT NULL
);

-- Decisions: including the user's choice over a session's advice.
CREATE TABLE decisions (
  id      TEXT PRIMARY KEY,
  step    TEXT REFERENCES steps(id),
  what    TEXT NOT NULL,
  reason  TEXT NOT NULL,
  advice  TEXT,                                -- the session's advice when the user chose otherwise
  by      TEXT NOT NULL,
  at      TEXT NOT NULL
);

-- Activity: one row per answered card, shown in the chat as one line, e.g. "Bash `npm run dev` requested: Approved".
-- Calls already allowed for the step are saved and shown the same way, e.g. "Bash `npm test`: Allowed for this step". address activity:<id>
CREATE TABLE activity (
  id         TEXT PRIMARY KEY,                 -- e.g. a-12
  step       TEXT REFERENCES steps(id),
  session    TEXT NOT NULL,                    -- the session that asked
  kind       TEXT NOT NULL CHECK (kind IN ('permission','plan','question','cases')),
  what       TEXT NOT NULL,                    -- what was asked, e.g. Bash `npm run dev`
  answer     TEXT NOT NULL,                    -- e.g. Approved, Denied, Allowed for this step, Way 2
  points_to  TEXT,                             -- the saved record it made, e.g. decision:d-3 or doc:plan; none for a permission
  at         TEXT NOT NULL
);

-- Words: the task word list. address word:<word>
CREATE TABLE words (
  word    TEXT PRIMARY KEY,                    -- lowercase
  meaning TEXT NOT NULL,
  by      TEXT NOT NULL,
  state   TEXT NOT NULL DEFAULT 'new' CHECK (state IN ('new','kept','changed')),
  at      TEXT NOT NULL
);

-- Lint: one row per run, one per finding. Rules themselves live in the app's Lint guidelines; address lint:<rule or finding id>
CREATE TABLE lint_runs (
  id         TEXT PRIMARY KEY,
  step       TEXT REFERENCES steps(id),
  repository TEXT NOT NULL,
  command    TEXT NOT NULL,                    -- e.g. npm run lint, or the app's own lint check
  exit_code  INTEGER,
  at         TEXT NOT NULL
);
CREATE TABLE lint_findings (
  id       TEXT PRIMARY KEY,
  run      TEXT NOT NULL REFERENCES lint_runs(id),
  rule     TEXT NOT NULL,
  path     TEXT NOT NULL,
  line     INTEGER,
  message  TEXT NOT NULL,
  baseline INTEGER NOT NULL DEFAULT 0          -- 1 = it was there when the task folder was made; the window hides these by default
);

-- Secrets: names only, never values.
CREATE TABLE secrets (
  name       TEXT PRIMARY KEY,                 -- e.g. API_TOKEN
  repository TEXT,
  file       TEXT NOT NULL,                    -- relative to the task folder, e.g. credentials/tokens.env
  added_at   TEXT NOT NULL
);

-- Change log: who changed which record, and when. No old values.
CREATE TABLE changes (
  at        TEXT NOT NULL,
  by        TEXT NOT NULL,
  address   TEXT NOT NULL,                     -- e.g. progress:p-8
  action    TEXT NOT NULL CHECK (action IN ('create','update','delete'))
);
