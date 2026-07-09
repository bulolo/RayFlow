ALTER TABLE rf_flink_cluster
    ADD COLUMN IF NOT EXISTS default_job_manager_memory VARCHAR(64),
    ADD COLUMN IF NOT EXISTS default_job_manager_cpu NUMERIC(10, 3),
    ADD COLUMN IF NOT EXISTS default_task_manager_memory VARCHAR(64),
    ADD COLUMN IF NOT EXISTS default_task_manager_cpu NUMERIC(10, 3),
    ADD COLUMN IF NOT EXISTS default_task_slots INT;

ALTER TABLE rf_flink_job
    ADD COLUMN IF NOT EXISTS job_manager_memory VARCHAR(64),
    ADD COLUMN IF NOT EXISTS job_manager_cpu NUMERIC(10, 3),
    ADD COLUMN IF NOT EXISTS task_manager_memory VARCHAR(64),
    ADD COLUMN IF NOT EXISTS task_manager_cpu NUMERIC(10, 3),
    ADD COLUMN IF NOT EXISTS task_slots INT;

UPDATE rf_flink_cluster
SET
    default_job_manager_memory = COALESCE(default_job_manager_memory, '1024m'),
    default_job_manager_cpu = COALESCE(default_job_manager_cpu, 1),
    default_task_manager_memory = COALESCE(default_task_manager_memory, '1024m'),
    default_task_manager_cpu = COALESCE(default_task_manager_cpu, 1),
    default_task_slots = COALESCE(default_task_slots, 1)
WHERE cluster_type = 'kubernetes'
  AND deployment_mode = 'application'
  AND deleted = 0;
