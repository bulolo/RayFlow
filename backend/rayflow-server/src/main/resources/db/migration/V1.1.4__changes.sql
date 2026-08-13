-- The Kubernetes Operator can trigger and track a savepoint by FlinkDeployment
-- before the runtime Flink Job ID has been reported.
ALTER TABLE rf_flink_savepoint
    ALTER COLUMN flink_job_id DROP NOT NULL;

ALTER TABLE rf_tenant
    ADD COLUMN IF NOT EXISTS checkpoint_retention INT NOT NULL DEFAULT 10;
