-- ==============================================================================
-- RayFlow 默认工作空间可选资源初始化
-- 仅在显式执行 make setup-default 时写入 K8s 运行时和镜像仓库。
-- ==============================================================================

\set ON_ERROR_STOP on

SELECT id AS default_tenant_id
FROM rf_tenant
WHERE tenant_slug = 'default'
  AND deleted = 0
LIMIT 1
\gset

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM rf_tenant
    WHERE tenant_slug = 'default'
      AND deleted = 0
  ) THEN
    RAISE EXCEPTION '默认工作空间不存在，请先启动后端完成系统初始化';
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 默认工作空间镜像仓库
-- ------------------------------------------------------------------------------

UPDATE rf_image_registry_config
SET
  registry_url = :'registry_url',
  namespace_name = :'registry_namespace',
  username = :'registry_username',
  password = :'registry_password',
  enabled = 1,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE tenant_id = :default_tenant_id;

INSERT INTO rf_image_registry_config (
  registry_url,
  namespace_name,
  username,
  password,
  enabled,
  tenant_id
)
SELECT
  :'registry_url',
  :'registry_namespace',
  :'registry_username',
  :'registry_password',
  1,
  :default_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_image_registry_config
  WHERE tenant_id = :default_tenant_id
);

-- ------------------------------------------------------------------------------
-- 默认工作空间 Kubernetes Application 运行时
-- 配置与 make setup-dev 的 k8s 运行时保持一致。
-- ------------------------------------------------------------------------------

UPDATE rf_flink_cluster
SET
  cluster_type = 'kubernetes',
  deployment_mode = 'application',
  address = NULL,
  gateway_address = NULL,
  status = 'UNTESTED',
  flink_version = :'flink_version',
  namespace_name = 'flink-dev',
  service_account = 'flink-dev',
  image = :'k8s_image',
  image_pull_policy = 'IfNotPresent',
  service_exposure_type = 'NODE_PORT',
  kube_config_ref = NULL,
  pod_template = $pod_template$
apiVersion: v1
kind: Pod
metadata:
  name: pod-template
spec:
  nodeSelector:
    env: dev
    flink: "true"
    dwd: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: dev-flink
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
      imagePullPolicy: IfNotPresent
      volumeMounts:
        - mountPath: /tmp/points
          name: flink-points-pvc
  volumes:
    - name: flink-points-pvc
      persistentVolumeClaim:
        claimName: flink-points-pvc
  imagePullSecrets:
    - name: image-registry-secret
$pod_template$,
  default_parallelism = 1,
  default_job_manager_memory = '1024m',
  default_job_manager_cpu = 1,
  default_task_manager_memory = '1024m',
  default_task_manager_cpu = 1,
  default_task_slots = 1,
  checkpoint_dir = 's3://rayflow-artifacts/checkpoints/k8s',
  savepoint_dir = 's3://rayflow-artifacts/savepoints/k8s',
  description = '默认工作空间 Kubernetes Application Flink Runtime',
  gateway_status = 'NOT_CONFIGURED',
  cluster_scope = 'TENANT',
  tenant_id = :default_tenant_id,
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE cluster_name = 'k8s'
  AND tenant_id = :default_tenant_id;

INSERT INTO rf_flink_cluster (
  cluster_name,
  cluster_type,
  deployment_mode,
  address,
  gateway_address,
  status,
  flink_version,
  namespace_name,
  service_account,
  image,
  image_pull_policy,
  service_exposure_type,
  kube_config_ref,
  pod_template,
  default_parallelism,
  default_job_manager_memory,
  default_job_manager_cpu,
  default_task_manager_memory,
  default_task_manager_cpu,
  default_task_slots,
  checkpoint_dir,
  savepoint_dir,
  description,
  gateway_status,
  cluster_scope,
  tenant_id
)
SELECT
  'k8s',
  'kubernetes',
  'application',
  NULL,
  NULL,
  'UNTESTED',
  :'flink_version',
  'flink-dev',
  'flink-dev',
  :'k8s_image',
  'IfNotPresent',
  'NODE_PORT',
  NULL,
  $pod_template$
apiVersion: v1
kind: Pod
metadata:
  name: pod-template
spec:
  nodeSelector:
    env: dev
    flink: "true"
    dwd: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: dev-flink
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
      imagePullPolicy: IfNotPresent
      volumeMounts:
        - mountPath: /tmp/points
          name: flink-points-pvc
  volumes:
    - name: flink-points-pvc
      persistentVolumeClaim:
        claimName: flink-points-pvc
  imagePullSecrets:
    - name: image-registry-secret
$pod_template$,
  1,
  '1024m',
  1,
  '1024m',
  1,
  1,
  's3://rayflow-artifacts/checkpoints/k8s',
  's3://rayflow-artifacts/savepoints/k8s',
  '默认工作空间 Kubernetes Application Flink Runtime',
  'NOT_CONFIGURED',
  'TENANT',
  :default_tenant_id
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_flink_cluster
  WHERE cluster_name = 'k8s'
    AND tenant_id = :default_tenant_id
);
