-- ==============================================================================
-- RayFlow 1.0.3 migration: add_scheduler_node_execution_enabled
-- ==============================================================================

ALTER TABLE rf_scheduler_workflow_node
    ADD COLUMN IF NOT EXISTS execution_enabled BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_scheduler_workflow_schedule_due
    ON rf_scheduler_workflow(status, next_run_time)
    WHERE deleted = 0 AND cron IS NOT NULL;
