ALTER TABLE rf_job_lineage
    ADD COLUMN IF NOT EXISTS runtime_mode_snapshot VARCHAR(32);

UPDATE rf_job_lineage l
SET runtime_mode_snapshot = COALESCE(j.runtime_mode, 'STREAMING')
FROM rf_job j
WHERE l.job_id = j.id
  AND l.tenant_id = j.tenant_id
  AND l.runtime_mode_snapshot IS NULL;
