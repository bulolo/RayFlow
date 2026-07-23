ALTER TABLE rf_flink_job
    ADD COLUMN IF NOT EXISTS k8s_deployment_name VARCHAR(128);

ALTER TABLE rf_flink_job_execution
    ADD COLUMN IF NOT EXISTS k8s_deployment_name VARCHAR(128);

UPDATE rf_flink_job
SET k8s_deployment_name = flink_job_id
WHERE k8s_deployment_name IS NULL
  AND flink_job_id IS NOT NULL
  AND (submit_type = 'K8S_APPLICATION' OR execution_mode = 'k8s-application');

UPDATE rf_flink_job_execution e
SET k8s_deployment_name = e.flink_job_id
FROM rf_flink_job j
WHERE e.job_id = j.id
  AND e.k8s_deployment_name IS NULL
  AND e.flink_job_id IS NOT NULL
  AND (j.submit_type = 'K8S_APPLICATION' OR j.execution_mode = 'k8s-application');

UPDATE rf_flink_job
SET flink_job_id = NULL
WHERE flink_job_id = k8s_deployment_name
  AND (submit_type = 'K8S_APPLICATION' OR execution_mode = 'k8s-application');

UPDATE rf_flink_job_execution e
SET flink_job_id = NULL
FROM rf_flink_job j
WHERE e.job_id = j.id
  AND e.flink_job_id = e.k8s_deployment_name
  AND (j.submit_type = 'K8S_APPLICATION' OR j.execution_mode = 'k8s-application');

UPDATE rf_platform_settings
SET buildkit_image = 'moby/buildkit:buildx-stable-1'
WHERE buildkit_image = '192.168.103.162:8088/rayflow/buildkit:buildx-stable-1';
