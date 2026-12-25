-- Task database upgrade 3 (new and old alike): one entities row per record, each module's own table keyed on it; joins use
-- the integer id, references the uid. JSON Schemas in schema/modules/ (test_ids.py keeps them equal). No doc text, no terminal output.

CREATE TABLE entities (
  id       INTEGER PRIMARY KEY,
  uid      BLOB NOT NULL UNIQUE,                     -- UUIDv7, 16 bytes; shown as text in addresses
  kind     TEXT NOT NULL,                            -- user, app, session, step_run, chat, terminal, doc, comment, review, message, error
  handle   TEXT NOT NULL,                            -- short name read in the chat: k17, plan, t-3, m-12
  by       INTEGER REFERENCES entities(id),          -- the person, a session or the app; NULL only for those two rows
  made_in  INTEGER REFERENCES entities(id),          -- a chat, terminal or step run; NULL = made outside ai_sloth or before origins were kept
  at       TEXT NOT NULL,
  UNIQUE (kind, handle)
);
CREATE INDEX entities_by ON entities (by, at);
CREATE INDEX entities_made_in ON entities (made_in, at);
CREATE INDEX entities_kind ON entities (kind);       -- with the row id behind it: the newest of a kind in one step
INSERT INTO entities (id, uid, kind, handle, at) VALUES
  (1, X'019b1200000070008000000000000001', 'user', 'local', '2026-12-12T00:00:00Z'),
  (2, X'019b1200000070008000000000000002', 'app', 'ai_sloth', '2026-12-12T00:00:00Z');

-- Links: a relation is added only when a screen shows it (answers, replaces, cites, made_from, decided_in).
CREATE TABLE links (
  from_id  INTEGER NOT NULL REFERENCES entities(id),
  rel      TEXT NOT NULL,
  to_id    INTEGER NOT NULL REFERENCES entities(id),
  by       INTEGER NOT NULL REFERENCES entities(id),
  at       TEXT NOT NULL,
  PRIMARY KEY (from_id, rel, to_id)
) WITHOUT ROWID;
CREATE INDEX links_to ON links (to_id, rel);
CREATE INDEX links_by ON links (by);

-- Events: append-only (opened, closed, renamed, edited, deleted); never updated, never terminal text.
CREATE TABLE events (
  id      INTEGER PRIMARY KEY,
  entity  INTEGER NOT NULL REFERENCES entities(id),
  type    TEXT NOT NULL,
  v       INTEGER NOT NULL DEFAULT 1,               -- the event's shape version
  by      INTEGER NOT NULL REFERENCES entities(id),
  at      TEXT NOT NULL,
  data    TEXT                                      -- small JSON for rare fields (an old title)
);
CREATE INDEX events_entity ON events (entity, at);
CREATE INDEX events_by ON events (by);

-- Chats: the main chat (handle coordinator) and each helper chat (chat1, chat2). address chat:<handle or uid>
CREATE TABLE chats (
  id         INTEGER PRIMARY KEY REFERENCES entities(id),
  title      TEXT NOT NULL,
  session    INTEGER REFERENCES entities(id),      -- the session answering in it
  closed_at  TEXT
);
CREATE INDEX chats_session ON chats (session);

-- Terminals: shells the user or a session opened; the text stays in the terminal. address terminal:<handle or uid>
CREATE TABLE terminals (
  id         INTEGER PRIMARY KEY REFERENCES entities(id),
  name       TEXT NOT NULL,                        -- the window's name for it: terminal-<uuid> or run-<name>
  cwd        TEXT,
  closed_at  TEXT
);
CREATE INDEX terminals_open ON terminals (closed_at, name) WHERE closed_at IS NULL;

-- Reviews: a reviewer's findings (comments.review points here); the summary stays in reviews.jsonl. address review:<handle or uid>
CREATE TABLE reviews (
  id       INTEGER PRIMARY KEY REFERENCES entities(id),
  round    INTEGER NOT NULL,
  verdict  TEXT CHECK (verdict IN ('comment','request_changes','approve'))
);

-- Comments: the searchable part of comments.jsonl, which keeps body, replies and history (and the review finding flow,
-- user 5 Dec). The first comments table was never written, so it is replaced. address comment:<id or uid>
DROP TABLE IF EXISTS comments;
CREATE TABLE comments (
  id         INTEGER PRIMARY KEY REFERENCES entities(id),
  on_entity  INTEGER REFERENCES entities(id),      -- the doc it is on; NULL for a line of code
  anchor     TEXT NOT NULL,                        -- L12 or L12-L20 in that doc, or file:<path>#L42
  review     INTEGER REFERENCES entities(id),      -- set for a review finding
  level      TEXT CHECK (level IN ('blocker','major','minor','info')),
  status     TEXT NOT NULL CHECK (status IN ('open','replied','resolved','resolved_by_ai','closed','cancelled','deleted'))
);
CREATE INDEX comments_on ON comments (on_entity, status);
CREATE INDEX comments_review ON comments (review, status) WHERE review IS NOT NULL;

-- Messages: a pointer to one chat turn in the harness's transcript, never its text. address message:<handle or uid>
CREATE TABLE messages (
  id          INTEGER PRIMARY KEY REFERENCES entities(id),
  uuid        TEXT NOT NULL UNIQUE,               -- the transcript entry's own uuid
  transcript  TEXT NOT NULL                       -- the transcript file
);

-- Errors: one line on a test, build, terminal or lint failure, with a pointer to the full output. address error:<handle or uid>
CREATE TABLE errors (
  id       INTEGER PRIMARY KEY REFERENCES entities(id),
  source   TEXT NOT NULL CHECK (source IN ('test','build','terminal','lint')),
  file     TEXT,
  line     INTEGER,
  summary  TEXT NOT NULL,
  pointer  TEXT                                   -- evidence:e-3, terminal:<uid>#L40 or lint:<finding id>
);

ALTER TABLE docs ADD COLUMN entity INTEGER REFERENCES entities(id);
CREATE UNIQUE INDEX docs_entity ON docs (entity);
