-- 0004_multi_roadmap.sql — beberapa roadmap aktif + pembeda selesai/arsip
-- Aditif: status tetap 'active' | 'archived'; alasan terminal disimpan terpisah.

ALTER TABLE roadmaps ADD COLUMN finished_reason TEXT
  CHECK (finished_reason IN ('completed', 'manual'));

UPDATE roadmaps
SET finished_reason = 'manual'
WHERE status = 'archived' AND finished_reason IS NULL;
