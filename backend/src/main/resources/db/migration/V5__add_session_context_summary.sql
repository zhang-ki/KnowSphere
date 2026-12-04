ALTER TABLE sessions ADD COLUMN context_summary VARCHAR(4000);
ALTER TABLE sessions ADD COLUMN summary_covered_until TIMESTAMP WITH TIME ZONE;
ALTER TABLE sessions ADD COLUMN summary_covered_turns INTEGER NOT NULL DEFAULT 0;
