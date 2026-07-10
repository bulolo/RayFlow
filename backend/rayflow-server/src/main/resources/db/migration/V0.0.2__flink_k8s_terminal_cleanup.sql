ALTER TABLE rf_flink_job_execution
    ADD COLUMN IF NOT EXISTS runtime_cluster_id BIGINT,
    ADD COLUMN IF NOT EXISTS operator_status_snapshot TEXT,
    ADD COLUMN IF NOT EXISTS cleanup_status VARCHAR(32) NOT NULL DEFAULT 'NOT_REQUIRED',
    ADD COLUMN IF NOT EXISTS cleanup_after TIMESTAMP,
    ADD COLUMN IF NOT EXISTS cleanup_attempts INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS cleanup_claimed_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS cleanup_completed_at TIMESTAMP,
    ADD COLUMN IF NOT EXISTS cleanup_error TEXT;

CREATE INDEX IF NOT EXISTS idx_flink_job_execution_cleanup
    ON rf_flink_job_execution(cleanup_status, cleanup_after)
    WHERE deleted = 0
      AND cleanup_status IN ('PENDING', 'FAILED', 'CLEANING');
