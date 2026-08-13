-- The Kubernetes Operator can trigger and track a savepoint by FlinkDeployment
-- before the runtime Flink Job ID has been reported.
ALTER TABLE rf_flink_savepoint
    ALTER COLUMN flink_job_id DROP NOT NULL;
