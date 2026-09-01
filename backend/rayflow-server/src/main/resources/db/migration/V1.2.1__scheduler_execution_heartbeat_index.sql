CREATE INDEX IF NOT EXISTS idx_scheduler_execution_active_heartbeat
    ON rf_scheduler_execution(status, heartbeat_at)
    WHERE deleted = 0 AND status IN ('PENDING', 'RUNNING');
