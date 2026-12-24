-- 0003_reference_sources.sql — riset per Concept, jenis sumber, sumber pesan chat
-- Aditif dan mempertahankan seluruh data lama.

ALTER TABLE concepts ADD COLUMN researched_at TEXT;

ALTER TABLE sources ADD COLUMN kind TEXT NOT NULL DEFAULT 'article'
  CHECK (kind IN ('article', 'video'));

ALTER TABLE chat_messages ADD COLUMN sources TEXT NOT NULL DEFAULT '[]';
