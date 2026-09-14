-- ==============================================================================
-- RayFlow 默认工作空间可选资源初始化
-- 仅在显式执行 make setup-default 时写入 K8s 运行时和镜像仓库。
-- ==============================================================================

\set ON_ERROR_STOP on
BEGIN;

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
-- 默认连接 data-center 集群，使用 dev Flink 节点与共享状态 PVC。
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
  service_account = 'flink',
  image = :'k8s_image',
  image_pull_policy = 'IfNotPresent',
  service_exposure_type = 'NODE_PORT',
  pod_template = $pod_template$
apiVersion: v1
kind: Pod
metadata:
  name: pod-template
spec:
  nodeSelector:
    env: "dev"
    flink: "true"
    dwd: "true"
    dws: "true"
    ads: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "dev"
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
      volumeMounts:
        - mountPath: /mnt/points
          name: flink-points-pvc
  volumes:
    - name: flink-points-pvc
      persistentVolumeClaim:
        claimName: flink-points-pvc
  imagePullSecrets:
    - name: image-registry-secret
$pod_template$,
  default_parallelism = 1,
  default_job_manager_memory = '1024Mi',
  default_job_manager_cpu = 1,
  default_task_manager_memory = '1024Mi',
  default_task_manager_cpu = 1,
  default_task_slots = 1,
  checkpoint_dir = 'file:///mnt/points/checkpoints',
  savepoint_dir = 'file:///mnt/points/savepoints',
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
  'flink',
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
    env: "dev"
    flink: "true"
    dwd: "true"
    dws: "true"
    ads: "true"
  tolerations:
    - key: "env"
      operator: "Equal"
      value: "dev"
      effect: "NoSchedule"
  containers:
    - name: flink-main-container
      volumeMounts:
        - mountPath: /mnt/points
          name: flink-points-pvc
  volumes:
    - name: flink-points-pvc
      persistentVolumeClaim:
        claimName: flink-points-pvc
  imagePullSecrets:
    - name: image-registry-secret
$pod_template$,
  1,
  '1024Mi',
  1,
  '1024Mi',
  1,
  1,
  'file:///mnt/points/checkpoints',
  'file:///mnt/points/savepoints',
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

-- ------------------------------------------------------------------------------
-- Kubernetes Session：沿用 k8s 的基础配置，但只初始化缺失记录。
-- 重跑 setup-default 不改写已有 Session 的状态、凭据或集群规格，不启动集群。
INSERT INTO rf_flink_cluster (
  cluster_name, cluster_type, deployment_mode, status, flink_version,
  namespace_name, service_account, image, image_pull_policy, service_exposure_type,
  kube_config_ref, pod_template, default_parallelism,
  default_job_manager_memory, default_job_manager_cpu,
  default_task_manager_memory, default_task_manager_cpu, default_task_slots,
  checkpoint_dir, savepoint_dir, jar_baseline, gateway_status, cluster_scope,
  description, tenant_id
)
SELECT 'k8s-session', 'kubernetes', 'session', 'STOPPED', source.flink_version,
  source.namespace_name, source.service_account, source.image, source.image_pull_policy,
  source.service_exposure_type, source.kube_config_ref, source.pod_template, 1,
  '1024Mi', 0.5, '1024Mi', 0.5, 1,
  source.checkpoint_dir, source.savepoint_dir, 'UNKNOWN', 'NOT_CONFIGURED', 'TENANT',
  '默认工作空间 Kubernetes Session Flink Runtime；创建后需手动启动', :default_tenant_id
FROM rf_flink_cluster source
WHERE source.cluster_name = 'k8s' AND source.tenant_id = :default_tenant_id AND source.deleted = 0
  AND NOT EXISTS (
    SELECT 1 FROM rf_flink_cluster existing
    WHERE existing.cluster_name = 'k8s-session' AND existing.tenant_id = :default_tenant_id
  )
ORDER BY source.id LIMIT 1;

-- 避免同名的非 Session / 已删除记录导致示例绑定错误。
SELECT id AS session_cluster_id FROM rf_flink_cluster
WHERE cluster_name = 'k8s-session' AND tenant_id = :default_tenant_id
  AND cluster_type = 'kubernetes' AND deployment_mode = 'session' AND deleted = 0
ORDER BY id LIMIT 1
\gset

-- Learning / Kubernetes SQL 示例
-- 流任务保留 Application；批任务使用 Session（先启动运行时，再发布/运行作业）。
-- ------------------------------------------------------------------------------

-- 迁移早期示例名称，作业名只表达用途，不暴露 DataGen 实现细节。
UPDATE rf_job
SET job_name = 'k8s-sql-stream-demo',
    updated_at = CURRENT_TIMESTAMP
WHERE tenant_id = :default_tenant_id
  AND job_name = 'learning-k8s-sql-datagen'
  AND NOT EXISTS (
    SELECT 1
    FROM rf_job existing
    WHERE existing.tenant_id = :default_tenant_id
      AND existing.job_name = 'k8s-sql-stream-demo'
  );

UPDATE rf_job
SET job_name = 'k8s-sql-batch-demo',
    updated_at = CURRENT_TIMESTAMP
WHERE tenant_id = :default_tenant_id
  AND job_name = 'learning-k8s-sql-datagen-batch'
  AND NOT EXISTS (
    SELECT 1
    FROM rf_job existing
    WHERE existing.tenant_id = :default_tenant_id
      AND existing.job_name = 'k8s-sql-batch-demo'
  );

UPDATE rf_job
SET
  job_group = 'learning/k8s',
  job_type = 'SQL',
  runtime_mode = 'STREAMING',
  submit_type = 'K8S_APPLICATION',
  execution_mode = 'k8s-application',
  cluster_id = (
    SELECT id
    FROM rf_flink_cluster
    WHERE cluster_name = 'k8s'
      AND tenant_id = :default_tenant_id
      AND deleted = 0
    ORDER BY id
    LIMIT 1
  ),
  status = 'CREATED',
  publish_status = 'UNPUBLISHED',
  content = $job$
-- K8s 有状态流任务示例：按有限键空间持续聚合，Checkpoint 会保存每个 id 的计数状态。
CREATE TEMPORARY TABLE k8s_learning_source (
  id BIGINT
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '100',
  'fields.id.kind' = 'random',
  'fields.id.min' = '1',
  'fields.id.max' = '1000'
);

CREATE TEMPORARY TABLE k8s_learning_sink (
  id BIGINT,
  event_count BIGINT
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO k8s_learning_sink
SELECT id, COUNT(*) AS event_count
FROM k8s_learning_source
GROUP BY id;
$job$,
  main_class = 'com.rayflow.flink.sqlrunner.RayFlowSqlRunner',
  args = '',
  flink_config = $config$
{
  "execution.checkpointing.interval": "30s"
}
$config$,
  parallelism = 1,
  savepoint_path = NULL,
  application_image = NULL,
  jar_uri = NULL,
  dependency_refs = NULL,
  description = 'K8s SQL 有状态流任务示例：持续按 id 聚合计数，用于验证 Checkpoint 与 Savepoint 恢复。',
  job_tags = 'learning,k8s,sql,streaming,demo',
  alert_channel_id = (
    SELECT id
    FROM rf_notification_channel
    WHERE tenant_id = :default_tenant_id
      AND name = '站内通知'
      AND type = 'inapp'
      AND deleted = 0
    ORDER BY id
    LIMIT 1
  ),
  alert_rule = 'FAILED',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE tenant_id = :default_tenant_id
  AND job_name = 'k8s-sql-stream-demo'
  AND (
    deleted <> 0
    OR content LIKE '%''fields.id.kind'' = ''sequence''%'
    OR content NOT LIKE '%K8s 有状态流任务示例%'
    OR flink_config LIKE '%learning-k8s-sql-datagen%'
    OR flink_config LIKE '%"pipeline.name"%'
    OR alert_rule IS DISTINCT FROM 'FAILED'
    OR description = '学习示例 - K8s Application SQL：发布时构建作业镜像，通过 Flink Kubernetes Operator 运行 Datagen 流任务。'
  );

INSERT INTO rf_job (
  job_name,
  job_group,
  job_type,
  runtime_mode,
  submit_type,
  execution_mode,
  cluster_id,
  status,
  publish_status,
  content,
  main_class,
  args,
  flink_config,
  parallelism,
  description,
  job_tags,
  alert_channel_id,
  alert_rule,
  tenant_id,
  created_by
)
SELECT
  'k8s-sql-stream-demo',
  'learning/k8s',
  'SQL',
  'STREAMING',
  'K8S_APPLICATION',
  'k8s-application',
  (
    SELECT id
    FROM rf_flink_cluster
    WHERE cluster_name = 'k8s'
      AND tenant_id = :default_tenant_id
      AND deleted = 0
    ORDER BY id
    LIMIT 1
  ),
  'CREATED',
  'UNPUBLISHED',
  $job$
-- K8s 有状态流任务示例：按有限键空间持续聚合，Checkpoint 会保存每个 id 的计数状态。
CREATE TEMPORARY TABLE k8s_learning_source (
  id BIGINT
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '100',
  'fields.id.kind' = 'random',
  'fields.id.min' = '1',
  'fields.id.max' = '1000'
);

CREATE TEMPORARY TABLE k8s_learning_sink (
  id BIGINT,
  event_count BIGINT
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO k8s_learning_sink
SELECT id, COUNT(*) AS event_count
FROM k8s_learning_source
GROUP BY id;
$job$,
  'com.rayflow.flink.sqlrunner.RayFlowSqlRunner',
  '',
  $config$
{
  "execution.checkpointing.interval": "30s"
}
$config$,
  1,
  'K8s SQL 有状态流任务示例：持续按 id 聚合计数，用于验证 Checkpoint 与 Savepoint 恢复。',
  'learning,k8s,sql,streaming,demo',
  (
    SELECT id
    FROM rf_notification_channel
    WHERE tenant_id = :default_tenant_id
      AND name = '站内通知'
      AND type = 'inapp'
      AND deleted = 0
    ORDER BY id
    LIMIT 1
  ),
  'FAILED',
  :default_tenant_id,
  (
    SELECT id
    FROM rf_user
    WHERE username = 'admin@rayflow.cn'
      AND deleted = 0
    ORDER BY id
    LIMIT 1
  )
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_job
  WHERE tenant_id = :default_tenant_id
    AND job_name = 'k8s-sql-stream-demo'
);

-- 有限 DataGen 批任务：生成固定数量的数据后正常结束。
UPDATE rf_job
SET
  job_group = 'learning/k8s',
  job_type = 'SQL',
  runtime_mode = 'BATCH',
  submit_type = 'REST',
  execution_mode = 'k8s-session',
  cluster_id = :session_cluster_id,
  status = 'CREATED',
  publish_status = 'UNPUBLISHED',
  content = $job$
-- K8s 批任务示例：number-of-rows 限制总量为 10,000 条，处理完成后任务会正常结束。
CREATE TEMPORARY TABLE k8s_learning_batch_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '10000',
  'fields.id.kind' = 'sequence',
  'fields.id.start' = '1',
  'fields.id.end' = '10000',
  'fields.name.length' = '8'
);

CREATE TEMPORARY TABLE k8s_learning_batch_sink (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO k8s_learning_batch_sink
SELECT id, name
FROM k8s_learning_batch_source;
$job$,
  main_class = 'com.rayflow.flink.sqlrunner.RayFlowSqlRunner',
  args = '',
  flink_config = '{}',
  parallelism = 1,
  job_manager_memory = NULL,
  job_manager_cpu = NULL,
  task_manager_memory = NULL,
  task_manager_cpu = NULL,
  task_slots = NULL,
  savepoint_path = NULL,
  application_image = NULL,
  jar_uri = NULL,
  dependency_refs = NULL,
  description = 'Kubernetes Session SQL 批任务示例：生成 10,000 条数据并写入 BlackHole；共享运行时负责 JM/TM 资源。',
  job_tags = 'learning,k8s,session,sql,batch,demo',
  alert_channel_id = (
    SELECT id
    FROM rf_notification_channel
    WHERE tenant_id = :default_tenant_id
      AND name = '站内通知'
      AND type = 'inapp'
      AND deleted = 0
    ORDER BY id
    LIMIT 1
  ),
  alert_rule = 'FAILED,CANCELED',
  updated_at = CURRENT_TIMESTAMP,
  deleted = 0
WHERE tenant_id = :default_tenant_id
  AND job_name = 'k8s-sql-batch-demo'
  -- 仅迁移闲置的旧模式，不重置已配置好的 Session 示例及运行记录。
  AND status IN ('CREATED', 'FINISHED', 'FAILED', 'CANCELED')
  AND NOT EXISTS (
    SELECT 1 FROM rf_job_execution execution
    WHERE execution.job_id = rf_job.id
      AND execution.status NOT IN ('FINISHED', 'FAILED', 'CANCELED', 'CANCELLED', 'SUSPENDED')
  )
  AND (
    execution_mode IS DISTINCT FROM 'k8s-session'
    OR submit_type IS DISTINCT FROM 'REST'
    OR cluster_id IS DISTINCT FROM :session_cluster_id
  );

INSERT INTO rf_job (
  job_name,
  job_group,
  job_type,
  runtime_mode,
  submit_type,
  execution_mode,
  cluster_id,
  status,
  publish_status,
  content,
  main_class,
  args,
  flink_config,
  parallelism,
  job_manager_memory,
  job_manager_cpu,
  task_manager_memory,
  task_manager_cpu,
  description,
  job_tags,
  alert_channel_id,
  alert_rule,
  tenant_id,
  created_by
)
SELECT
  'k8s-sql-batch-demo',
  'learning/k8s',
  'SQL',
  'BATCH',
  'REST',
  'k8s-session',
  :session_cluster_id,
  'CREATED',
  'UNPUBLISHED',
  $job$
-- K8s 批任务示例：number-of-rows 限制总量为 10,000 条，处理完成后任务会正常结束。
CREATE TEMPORARY TABLE k8s_learning_batch_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'number-of-rows' = '10000',
  'fields.id.kind' = 'sequence',
  'fields.id.start' = '1',
  'fields.id.end' = '10000',
  'fields.name.length' = '8'
);

CREATE TEMPORARY TABLE k8s_learning_batch_sink (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'blackhole'
);

INSERT INTO k8s_learning_batch_sink
SELECT id, name
FROM k8s_learning_batch_source;
$job$,
  'com.rayflow.flink.sqlrunner.RayFlowSqlRunner',
  '',
  '{}',
  1,
  NULL,
  NULL,
  NULL,
  NULL,
  'Kubernetes Session SQL 批任务示例：生成 10,000 条数据并写入 BlackHole；共享运行时负责 JM/TM 资源。',
  'learning,k8s,session,sql,batch,demo',
  (
    SELECT id
    FROM rf_notification_channel
    WHERE tenant_id = :default_tenant_id
      AND name = '站内通知'
      AND type = 'inapp'
      AND deleted = 0
    ORDER BY id
    LIMIT 1
  ),
  'FAILED,CANCELED',
  :default_tenant_id,
  (
    SELECT id
    FROM rf_user
    WHERE username = 'admin@rayflow.cn'
      AND deleted = 0
    ORDER BY id
    LIMIT 1
  )
WHERE NOT EXISTS (
  SELECT 1
  FROM rf_job
  WHERE tenant_id = :default_tenant_id
    AND job_name = 'k8s-sql-batch-demo'
);

COMMIT;
