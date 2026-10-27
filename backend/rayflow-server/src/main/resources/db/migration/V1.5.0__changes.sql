ALTER TABLE rf_job_lineage
    ADD COLUMN IF NOT EXISTS source_type VARCHAR(64);
