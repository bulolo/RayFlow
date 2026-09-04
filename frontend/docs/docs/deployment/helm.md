# Kubernetes Helm 部署

仓库内的 `deploy/helm/rayflow` Chart 可在 Kubernetes 中部署 RayFlow 控制面。默认包含 Backend、Admin、Nginx、PostgreSQL、Redis、RustFS、Image Build Worker 和内置 Flink Standalone。

> 该 Chart 部署 RayFlow 自身及内置 Standalone，不会替你安装 Flink Kubernetes Operator。需要运行 K8s Application 作业时，还必须按 `deploy/kubernetes/README.md` 准备 Operator、CRD、Namespace、ServiceAccount、RBAC、存储和镜像拉取权限。

## 快速验证

```bash
helm upgrade --install rayflow deploy/helm/rayflow \
  --namespace rayflow \
  --create-namespace

kubectl -n rayflow rollout status deployment/rayflow-backend
kubectl -n rayflow port-forward svc/rayflow-nginx 8080:80
```

访问 `http://localhost:8080`。默认 Nginx Service 是 `ClusterIP`，生产环境应配置 Ingress、TLS 和可信来源限制。

## 生产 values

不要直接使用 Chart 中的示例密码。建议创建独立 values 文件，并把密钥放入 Secret 管理系统：

```yaml
global:
  imageRegistry: registry.example.com/rayflow
  imageTag: "<release-version>"
  imagePullSecrets:
    - name: registry-credentials
  storageClass: fast-storage
  timezone: Asia/Shanghai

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

nginx:
  ingress:
    enabled: true
    className: nginx
    hosts:
      - host: rayflow.example.com
        paths:
          - path: /
            pathType: Prefix
```

共享 Secret 至少需要包含以下键；社区版的 `RAYFLOW_LICENSE_KEY` 可以为空，但键本身仍需存在：

```text
RAYFLOW_LICENSE_KEY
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
POSTGRES_PASSWORD
RUSTFS_ACCESS_KEY
RUSTFS_SECRET_KEY
```

其中 `POSTGRES_PASSWORD` 与 `RAYFLOW_DB_PASSWORD` 应相同，`RUSTFS_ACCESS_KEY`/`RUSTFS_SECRET_KEY` 应与对应的 `RAYFLOW_ARTIFACT_S3_*` 值相同。生产 Secret 应在 Helm 安装前创建，并由 GitOps Secret 方案或集群密钥服务管理，不要提交明文 values。

## 持久化

生产环境至少为以下数据准备持久化策略：

- PostgreSQL 数据；
- RustFS Artifact 和 Lake Bucket；
- Worker Docker/BuildKit 缓存与任务状态；
- Backend OOM Heap Dump；
- 外部 Flink 的 Checkpoint 与 Savepoint。

内置 Redis 默认不启用持久化。若业务依赖需要持久 Redis，应启用 PVC 或改用外部高可用服务。

## 外部依赖

可以关闭内置 PostgreSQL、Redis、RustFS 或 Flink，并通过 `backend.env` 和各组件 `auth.existingSecret` 指向外部服务。外部 S3 Bucket 需要预先创建；控制面和 K8s Application Pod 使用不同网络入口时，同时配置 Pod 可达的 Artifact S3 Endpoint。

Worker 使用特权 Docker-in-Docker。集群安全策略不允许特权容器时，可设置：

```yaml
worker:
  enabled: false
```

关闭后 K8s Application 作业镜像构建不可用，Standalone SQL/JAR 管理能力不因此自动消失。

## 升级

升级前备份数据库和 Secret，固定目标镜像版本并先渲染校验：

```bash
helm lint deploy/helm/rayflow
helm template rayflow deploy/helm/rayflow -n rayflow -f values-prod.yaml > /tmp/rayflow-rendered.yaml
helm upgrade rayflow deploy/helm/rayflow \
  --namespace rayflow \
  -f values-prod.yaml \
  --wait --timeout 10m
```

Flyway 仍由 Backend 启动时执行。Helm Release 回滚不会自动回滚数据库，也不会终止已经提交到外部 Flink/K8s 的作业，原则与 [Docker 升级和回滚](./operations)一致。

## 检查命令

```bash
kubectl -n rayflow get pods,svc,pvc
kubectl -n rayflow logs deployment/rayflow-backend --tail=300
kubectl -n rayflow logs deployment/rayflow-worker --tail=300
kubectl -n rayflow describe pod <pod-name>
```

镜像拉取失败检查 Registry Secret；PVC Pending 检查 StorageClass；Backend 启动失败优先检查数据库、Secret 和 Flyway；K8s Application 失败还需到作业目标 Namespace 查看 `FlinkDeployment`、Pod 和 Event。
