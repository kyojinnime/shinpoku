-- 0002_learning_engine.sql — mini-lesson per Concept, mastery gate, review kinds
-- Aditif dan mempertahankan seluruh data lama.

ALTER TABLE concepts ADD COLUMN objective TEXT NOT NULL DEFAULT '';
ALTER TABLE concepts ADD COLUMN teach_back_passed INTEGER NOT NULL DEFAULT 0
  CHECK (teach_back_passed IN (0, 1));
ALTER TABLE concepts ADD COLUMN lesson_variant INTEGER NOT NULL DEFAULT 0
  CHECK (lesson_variant >= 0);

CREATE TABLE concept_lessons (
  concept_id TEXT PRIMARY KEY REFERENCES concepts(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  is_fallback INTEGER NOT NULL DEFAULT 0 CHECK (is_fallback IN (0, 1)),
  needs_regeneration INTEGER NOT NULL DEFAULT 0
    CHECK (needs_regeneration IN (0, 1)),
  variant INTEGER NOT NULL DEFAULT 0 CHECK (variant >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

ALTER TABLE review_items ADD COLUMN kind TEXT NOT NULL DEFAULT 'recall'
  CHECK (kind IN ('recall', 'application'));

UPDATE review_items
SET kind = CASE interval_days
  WHEN 3 THEN 'application'
  WHEN 7 THEN 'recall'
  WHEN 14 THEN 'application'
  WHEN 30 THEN 'recall'
  WHEN 60 THEN 'application'
  ELSE 'recall'
END;

CREATE TABLE session_answers_new (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  review_item_id TEXT REFERENCES review_items(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('recall', 'teach_back', 'task', 'application')),
  answer TEXT NOT NULL,
  feedback TEXT NOT NULL DEFAULT '',
  feedback_detail TEXT NOT NULL DEFAULT '',
  score INTEGER CHECK (score BETWEEN 1 AND 4),
  passed INTEGER CHECK (passed IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO session_answers_new (
  id, session_id, review_item_id, kind, answer, feedback, feedback_detail,
  score, passed, created_at
)
SELECT
  id, session_id, review_item_id, kind, answer, feedback, '',
  score, passed, created_at
FROM session_answers;

DROP TABLE session_answers;
ALTER TABLE session_answers_new RENAME TO session_answers;
CREATE INDEX idx_session_answers_session ON session_answers (session_id);

CREATE TABLE usage_records_new (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL
    CHECK (purpose IN ('roadmap', 'lesson', 'session', 'feedback', 'chat', 'research', 'test', 'title')),
  provider_id TEXT REFERENCES ai_providers(id) ON DELETE SET NULL,
  model TEXT NOT NULL,
  tokens_in INTEGER NOT NULL DEFAULT 0 CHECK (tokens_in >= 0),
  tokens_out INTEGER NOT NULL DEFAULT 0 CHECK (tokens_out >= 0),
  cost_micros INTEGER NOT NULL DEFAULT 0 CHECK (cost_micros >= 0),
  estimated INTEGER NOT NULL DEFAULT 0 CHECK (estimated IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO usage_records_new (
  id, purpose, provider_id, model, tokens_in, tokens_out, cost_micros,
  estimated, created_at
)
SELECT
  id, purpose, provider_id, model, tokens_in, tokens_out, cost_micros,
  estimated, created_at
FROM usage_records;

DROP TABLE usage_records;
ALTER TABLE usage_records_new RENAME TO usage_records;
CREATE INDEX idx_usage_records_created ON usage_records (created_at);
