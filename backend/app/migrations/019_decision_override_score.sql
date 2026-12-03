-- migration 019: support score override on decision
ALTER TABLE Decision ADD COLUMN IF NOT EXISTS override_score DECIMAL(5, 2);
