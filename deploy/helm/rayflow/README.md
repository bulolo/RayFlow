# RayFlow Helm Chart

该 Chart 用于在 Kubernetes 中部署 RayFlow。

默认会部署：

- Backend
- Admin
- Nginx
- PostgreSQL
- Redis
- RustFS
- Image Build Worker
- 内置 Flink Standalone

## 快速部署

```bash
helm upgrade --install rayflow deploy/helm/rayflow \
  --namespace rayflow \
  --create-namespace
```

默认入口是 `nginx` Service，类型为 `ClusterIP`。本地验证可使用：

```bash
kubectl -n rayflow port-forward svc/rayflow-nginx 8080:80
```

然后访问：

```text
http://localhost:8080
```

## 生产建议

配置许可证时可以设置 `licenseKey=<Pulse signed_token>`；也可以留空，让平台先以社区版启动，再从平台设置上传授权。无论采用哪种方式，校验企业授权都必须设置 `backend.env.PULSE_PRODUCT_PUBLIC_KEY=<Pulse 产品公钥>`；Enterprise 还必须设置 `edition=enterprise`。Community 可以不配置许可证，也可以使用 Community 类型许可证。并先在 Pulse
导出该产品的加密备份。许可证私钥不进入 RayFlow 或 Helm Secret；Backend 镜像内置
`pulse-agent`，无需额外部署 sidecar 或配置 agent 路径。

生产环境建议至少覆盖以下配置：

```bash
helm upgrade --install rayflow deploy/helm/rayflow \
  --namespace rayflow \
  --create-namespace \
  --set global.imageRegistry=ccr.ccs.tencentyun.com/rayflow \
  --set global.imageTag=1.0.6 \
  --set secrets.jwtSecret='change-this-to-a-random-secret-at-least-32-bytes' \
  --set secrets.secretEncryptionKey='change-this-to-a-random-secret-encryption-key' \
  --set postgresql.auth.password='change-me' \
  --set redis.auth.password='change-me' \
  --set rustfs.auth.accessKey='change-me' \
  --set rustfs.auth.secretKey='change-me'
```

如果使用外部 PostgreSQL / Redis / S3 / Flink，可以关闭内置组件并配置对应地址和凭据。
关闭内置 Flink 后，平台不提供运行时重启操作；外部 Flink 的生命周期由其部署系统管理。
密码可以直接填在各组件的 `auth` 配置中；如果不希望密码落在 values 文件里，则创建 Kubernetes Secret，并通过 `existingSecret` 引用。
`backend.env` 用于补充额外后端环境变量；数据库、Redis、S3、Flink 这些 Chart 已内置的变量优先使用下面示例里的固定字段。
内置 RustFS 开启时，Flink K8s Pod 默认通过 Kubernetes Service DNS 访问 S3：`http://<release>-rustfs.<namespace>.svc.cluster.local:9000`。

```yaml
postgresql:
  enabled: false
  auth:
    database: rayflow
    username: rayflow
    password: your-postgres-password
    # 如果不希望密码写在 values 中，可以提前创建 Secret，并在这里引用。
    # Secret key 需要包含：RAYFLOW_DB_PASSWORD
    existingSecret: ""

redis:
  enabled: false
  auth:
    password: your-redis-password
    # 可选。Secret key 需要包含：RAYFLOW_REDIS_PASSWORD
    existingSecret: ""

rustfs:
  enabled: false
  auth:
    accessKey: your-s3-access-key
    secretKey: your-s3-secret-key
    # 可选。Secret key 需要包含：
    # RAYFLOW_ARTIFACT_S3_ACCESS_KEY
    # RAYFLOW_ARTIFACT_S3_SECRET_KEY
    existingSecret: ""

flink:
  enabled: false

backend:
  # 生产环境应绑定 PVC，避免 Pod 重建后丢失 OOM Heap Dump。
  heapDump:
    enabled: true
    existingClaim: rayflow-backend-heapdumps
  javaToolOptions: "-Xms512m -Xmx1280m -XX:+HeapDumpOnOutOfMemoryError -XX:HeapDumpPath=/var/lib/rayflow/heapdumps -XX:+ExitOnOutOfMemoryError"
  env:
    RAYFLOW_DB_HOST: postgres.example.com
    RAYFLOW_DB_PORT: "5432"
    RAYFLOW_DB_NAME: rayflow
    RAYFLOW_DB_USER: rayflow
    RAYFLOW_REDIS_HOST: redis.example.com
    RAYFLOW_REDIS_PORT: "6379"
    RAYFLOW_ARTIFACT_S3_ENDPOINT: http://minio.example.com:9000
    # 可选。默认复用 RAYFLOW_ARTIFACT_S3_ENDPOINT。
    # 只有当 Flink K8s Application Pod 访问 S3 需要不同地址时才配置。
    RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT: http://minio-k8s.example.com:9000
    RAYFLOW_BUILTIN_FLINK_REST_URL: http://flink-jobmanager:8081
    RAYFLOW_BUILTIN_FLINK_SQL_GATEWAY_URL: http://flink-sql-gateway:8083

artifact:
  s3:
    bucket: rayflow-artifacts
    lakeBucket: rayflow-lake
    region: us-east-1
    pathStyle: "true"
```

也可以把密码全部放在同一个已有 Secret 中：

```yaml
secrets:
  create: false
  existingSecret: rayflow-secret

postgresql:
  auth:
    existingSecret: rayflow-secret

redis:
  auth:
    existingSecret: rayflow-secret

rustfs:
  auth:
    existingSecret: rayflow-secret
```

该 Secret 至少需要包含：

```text
RAYFLOW_JWT_SECRET
RAYFLOW_SECRET_ENCRYPTION_KEY
RAYFLOW_SUPER_ADMIN_USERNAME
RAYFLOW_SUPER_ADMIN_PASSWORD
RAYFLOW_DEFAULT_TENANT_ADMIN_USERNAME
RAYFLOW_DEFAULT_TENANT_ADMIN_PASSWORD
RAYFLOW_DB_PASSWORD
RAYFLOW_REDIS_PASSWORD
RAYFLOW_ARTIFACT_S3_ACCESS_KEY
RAYFLOW_ARTIFACT_S3_SECRET_KEY
```

## Image Build Worker

Worker 使用 Docker-in-Docker，需要特权容器：

```yaml
worker:
  enabled: true
  privileged: true
```

如果集群不允许特权容器，可以关闭 worker；此时 K8s Application 镜像构建能力不可用。
