ALTER TABLE rf_job_lineage
    ADD COLUMN IF NOT EXISTS runtime_mode_snapshot VARCHAR(32);

UPDATE rf_job_lineage l
SET runtime_mode_snapshot = COALESCE(j.runtime_mode, 'STREAMING')
FROM rf_job j
WHERE l.job_id = j.id
  AND l.tenant_id = j.tenant_id
  AND l.runtime_mode_snapshot IS NULL;

ALTER TABLE rf_scheduler_workflow_node
    ADD COLUMN IF NOT EXISTS start_delay_seconds INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS downstream_delay_seconds INT NOT NULL DEFAULT 0;
