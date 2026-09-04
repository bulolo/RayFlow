ALTER TABLE rf_flink_job_comparison_source
    ADD COLUMN IF NOT EXISTS workspace_name VARCHAR(128);

UPDATE rf_flink_job_comparison_source
SET workspace_name = workspace_slug
WHERE workspace_name IS NULL;

ALTER TABLE rf_flink_job_comparison_source
    ALTER COLUMN workspace_name SET NOT NULL;
