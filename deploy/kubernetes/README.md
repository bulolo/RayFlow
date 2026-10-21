# RayFlow Kubernetes 运行环境全新部署

本文记录在已有可用 Kubernetes 集群上部署 RayFlow Kubernetes Application / Session 运行环境的
完整过程，包括：

1. 检查和准备节点标签。
2. 安装 cert-manager `v1.21.1`。
3. 安装 Flink Kubernetes Operator `1.15.0`。
4. 验证 CRD、Webhook、RBAC 和 RayFlow Flink 2.2.1 作业。
5. 配置 Kubernetes Session、SQL Gateway 和公共 lib PVC，见第 10.6 节。

本文只描述全新安装，不包含旧版本升级。Operator Chart 相关命令统一在
`deploy/kubernetes` 目录执行。

前提是集群网络、DNS 和节点容器运行时已正常工作，并已安装 kubectl、Helm。
本文不包含 Kubernetes 集群、NFS 存储服务和 RayFlow 平台本身的安装；作业验证前
还需要可用的 RayFlow 后端、镜像构建 Worker、镜像仓库及对象存储。

## 1. 部署版本

| 组件 | 版本 | 说明 |
| --- | --- | --- |
| Kubernetes | `1.34` | 当前目标集群版本 |
| Helm | `3.x` | Kubernetes 包管理工具 |
| cert-manager | `v1.21.1` | 为 Operator Webhook 签发证书 |
| Flink Kubernetes Operator | `1.15.0` | 支持 Flink 2.2.x 和 `v2_2` CRD |
| Flink | `2.2.1` | RayFlow K8s Application 作业运行时 |

Operator Helm 包已保存到仓库：

```text
./flink-kubernetes-operator-1.15.0-helm.tgz
```

## 2. 检查 Kubernetes 和 Helm

将配置路径替换为实际文件。后续 `kubectl` 和 `helm` 命令在同一终端执行，
使用该 `KUBECONFIG`：

```bash
export KUBECONFIG=/absolute/path/to/kubeconfig
kubectl config current-context
kubectl version
helm version
kubectl get nodes -o wide
```

确认集群可访问，并且目标节点处于 `Ready` 状态。

## 3. 准备节点标签

cert-manager 和 Flink Operator 组件都限制在具有以下标签的节点：

```text
system=true
```

检查符合条件的节点：

```bash
kubectl get nodes -l 'system=true'
```

该命令至少要返回一个 `Ready` 节点，否则对应 Pod 会一直处于
`Pending`。

如果节点尚未设置标签，可按实际节点名称执行：

```bash
kubectl label node <NODE_NAME> system=true --overwrite
```

## 4. 安装 cert-manager

添加 Jetstack Helm 仓库：

```bash
helm repo add jetstack https://charts.jetstack.io
helm repo update jetstack
```

安装 cert-manager `v1.21.1`。命令同时创建 cert-manager CRD，并将所有组件
限制到 `system=true` 节点：

该 Chart 已在 Jetstack Helm 仓库和官方 OCI 仓库验证可用，要求 Kubernetes
`>= 1.22.0`，本文目标集群 `1.34` 满足要求。`installCRDs` 已弃用，因此使用
`crds.enabled=true`。命令只额外增加 `system=true`；Chart 默认保留的
`kubernetes.io/os=linux` 在全 Linux 集群中不会进一步缩小调度范围。

```bash
helm install cert-manager jetstack/cert-manager \
  --namespace cert-manager \
  --create-namespace \
  --version v1.21.1 \
  --set crds.enabled=true \
  --set-string nodeSelector.system=true \
  --set-string webhook.nodeSelector.system=true \
  --set-string cainjector.nodeSelector.system=true \
  --set-string startupapicheck.nodeSelector.system=true \
  --wait \
  --timeout 10m
```

### 验证 cert-manager

```bash
helm status cert-manager -n cert-manager

kubectl get pods -n cert-manager -o wide

kubectl rollout status deployment/cert-manager \
  -n cert-manager --timeout=5m

kubectl rollout status deployment/cert-manager-webhook \
  -n cert-manager --timeout=5m

kubectl rollout status deployment/cert-manager-cainjector \
  -n cert-manager --timeout=5m
```

期望三个组件的 Pod 均处于 `Running` 和 Ready 状态。

检查 cert-manager CRD：

```bash
kubectl get crd certificates.cert-manager.io \
  certificaterequests.cert-manager.io \
  issuers.cert-manager.io
```

## 5. 检查 Operator 部署包

```bash
helm show chart \
  ./flink-kubernetes-operator-1.15.0-helm.tgz
```

期望输出包含：

```text
name: flink-kubernetes-operator
version: 1.15.0
appVersion: 1.15.0
```

官方部署包 SHA-512：

```text
13076a6cbc92136da01aa67f4881ca2bb12d44697f782616b3f2e5b185e915cbb3ed7dd00de5b14ad81c408aebd7cbffa1611e96538d36389261780a75935781
```

校验命令：

```bash
shasum -a 512 \
  ./flink-kubernetes-operator-1.15.0-helm.tgz
```

## 6. 安装 Flink Kubernetes Operator

Operator 安装到独立的 `flink-operator-system` Namespace，并且只监听作业
Namespace `flink`、`flink-dev`。将控制器与作业资源隔离，可以避免清理作业
Namespace 时误删 Operator。

### 6.1 提前创建集群级节点读取权限

这里的“创建节点权限”是指允许 Flink Operator 向 Kubernetes 查询集群的节点列表及
节点 IP 等信息，不会创建节点，也不会修改节点。

NodePort 暴露的 Flink REST API / Web UI 地址由两部分组成：

```text
http://<节点 IP>:<Service 的 nodePort 端口>
```

Service 提供端口号，Operator 在处理这类访问地址时还需要查询节点信息。
如果 Operator 账号没有 `list nodes` 权限，Kubernetes 就会拒绝这次查询，出现
`nodes is forbidden`。这一权限用于 Operator 查询节点信息；RayFlow 浏览器端访问
Flink UI 仍使用本文第 9 节说明的后端代理流程。

本节的 RBAC 清单包含两个资源：

- `ClusterRole`：定义“允许查询节点列表”的权限，仅包含 `list nodes`。
- `ClusterRoleBinding`：将该权限授予 `flink-operator-system` 中的
  `flink-operator` ServiceAccount，也就是 Operator 使用的账号。

安装前配置好，是为了让 Operator 第一次部署 NodePort 作业时就能完成查询，
避免部署后再因权限报错而补配置。这项授权在同一集群创建一次即可，同时适用于
Operator 管理的 `flink` 和 `flink-dev`，不需要按作业 Namespace 分别创建。

Chart `1.15.0` 在设置 `watchNamespaces={flink,flink-dev}` 后会生成
命名空间级 `Role/RoleBinding`；即使设置 `rbac.nodesRule.create=true`，节点规则也只会
加入这些 Role，无法对集群级的 Node 资源授权。

因此，首次安装必须先应用同目录的 [flink-operator-node-reader.yaml](./flink-operator-node-reader.yaml)：

```bash
kubectl apply -f ./flink-operator-node-reader.yaml
```

确认执行成功后再安装 Helm release。
ClusterRoleBinding 可以先于 ServiceAccount 创建，后者由 Helm 在下一步创建。
部署账号需要具备创建这些 RBAC 资源及授予该权限的能力。

该文件由部署流程独立维护，不属于 Operator Helm release；请与本 README 一起保存，
每次部署先执行上述 `apply`，重复执行不会重复创建资源。

### 6.2 安装 Operator

通过 `helm upgrade --install` 设置目标环境所需的镜像、节点调度和命名空间 RBAC：

```bash
kubectl create namespace flink --dry-run=client -o yaml | kubectl apply -f -
kubectl create namespace flink-dev --dry-run=client -o yaml | kubectl apply -f -

helm upgrade --install flink-kubernetes-operator \
  ./flink-kubernetes-operator-1.15.0-helm.tgz \
  --namespace flink-operator-system \
  --create-namespace \
  --set 'watchNamespaces={flink,flink-dev}' \
  --set image.repository=ghcr.m.daocloud.io/apache/flink-kubernetes-operator \
  --set image.tag=1.15.0 \
  --set-string operatorPod.nodeSelector.system=true \
  --set rbac.create=true \
  --set rbac.nodesRule.create=false \
  --set jobServiceAccount.create=true \
  --set jobServiceAccount.name=flink \
  --wait \
  --timeout 10m
```

安装参数的作用：

- 使用 `ghcr.m.daocloud.io/apache/flink-kubernetes-operator:1.15.0` 镜像。
- Operator Pod 只调度到 `system=true` 节点。
- Node 读取权限由第 6.1 节的独立 ClusterRole/ClusterRoleBinding 提供；
  `rbac.nodesRule.create=false` 避免在命名空间 Role 中生成无效的节点规则。
- 只监听 `flink` 和 `flink-dev`，并由 Helm 在两个 Namespace 中分别创建
  Flink 作业账号 `flink`、作业 Role/RoleBinding 和 Operator Role/RoleBinding。
- Operator 控制器 Pod 使用 Helm 自动配置的
  `flink-operator-system/flink-operator`，无需在 RayFlow 中填写。
- Flink JobManager/TaskManager 使用各作业 Namespace 内的 `flink`，实际身份为
  `flink/flink` 或 `flink-dev/flink`。

首次安装会创建以下 Flink CRD：

- `FlinkDeployment`
- `FlinkSessionJob`
- `FlinkStateSnapshot`
- `FlinkBlueGreenDeployment`

## 7. 验证 Operator

查看 Helm release 和 Deployment：

```bash
helm status flink-kubernetes-operator -n flink-operator-system

kubectl rollout status deployment/flink-kubernetes-operator \
  -n flink-operator-system \
  --timeout=5m

kubectl get deployment,pod -n flink-operator-system \
  -l app.kubernetes.io/name=flink-kubernetes-operator \
  -o wide
```

确认镜像和节点选择：

```bash
kubectl get deployment flink-kubernetes-operator \
  -n flink-operator-system \
  -o jsonpath='{.spec.template.spec.containers[*].image}{"\n"}{.spec.template.spec.nodeSelector}{"\n"}'
```

检查 Operator 日志：

```bash
kubectl logs deployment/flink-kubernetes-operator \
  -n flink-operator-system \
  -c flink-kubernetes-operator \
  --tail=200
```

## 8. 验证 Webhook 证书

Operator Chart 会创建自签名 Issuer 和 Certificate，cert-manager 负责签发
Webhook Secret：

```bash
kubectl get issuer,certificate,certificaterequest -n flink-operator-system
kubectl get secret webhook-server-cert -n flink-operator-system

kubectl get validatingwebhookconfiguration,mutatingwebhookconfiguration \
  | grep flink
```

期望结果：

- `flink-operator-selfsigned-issuer` 为 Ready。
- `flink-operator-serving-cert` 为 Ready。
- `webhook-server-cert` Secret 存在。

## 9. 验证 CRD 和 RBAC

确认所有 Flink CRD：

```bash
kubectl get crd \
  flinkdeployments.flink.apache.org \
  flinksessionjobs.flink.apache.org \
  flinkstatesnapshots.flink.apache.org \
  flinkbluegreendeployments.flink.apache.org
```

确认 `FlinkDeployment` 支持 Flink 2.2：

```bash
kubectl get crd flinkdeployments.flink.apache.org \
  -o jsonpath='{.spec.versions[?(@.storage==true)].schema.openAPIV3Schema.properties.spec.properties.flinkVersion.enum}{"\n"}'
```

输出必须包含 `v2_2`。

检查 Operator 跨命名空间权限和 Node 读取权限：

```bash
kubectl auth can-i list flinkdeployments.flink.apache.org \
  --as=system:serviceaccount:flink-operator-system:flink-operator \
  -n flink

kubectl auth can-i list flinkdeployments.flink.apache.org \
  --as=system:serviceaccount:flink-operator-system:flink-operator \
  -n flink-dev

kubectl auth can-i list nodes \
  --as=system:serviceaccount:flink-operator-system:flink-operator
```

三条命令都应返回 `yes`。

进一步以 Operator 身份实际读取节点列表：

```bash
kubectl get nodes -o name \
  --as=system:serviceaccount:flink-operator-system:flink-operator
```

必须成功返回节点列表后，再进入第 10 节提交作业。若 `list nodes` 返回 `no`，
检查第 6.1 节清单是否已应用到同一个集群，以及绑定的 ServiceAccount 名称和
Namespace 是否与 Operator 一致。

确认 Helm 已在两个作业 Namespace 创建 Flink 作业账号 `flink`，并验证其
作业资源权限：

```bash
kubectl get serviceaccount flink -n flink
kubectl get serviceaccount flink -n flink-dev

kubectl auth can-i create pods \
  --as=system:serviceaccount:flink:flink \
  -n flink

kubectl auth can-i create pods \
  --as=system:serviceaccount:flink-dev:flink \
  -n flink-dev
```

四条命令均应成功；两个权限检查应返回 `yes`。

### RayFlow 运行时凭证

RayFlow 通过后端代理统一访问所有部署模式的 Flink UI，浏览器不会直接访问 Docker 内部
地址或 Kubernetes Service。Kubernetes Application 运行时使用配置中的 KubeConfig 建立
REST Service 端口转发。按当前提交、预检和保存点实现，关键权限如下：

| 用途 | 资源 | 权限 |
| --- | --- | --- |
| 集群预检 | 目标 Namespace、`flinkdeployments.flink.apache.org` CRD | `get`（集群级，按资源名称授权） |
| 作业账号检查 | 目标 Namespace 中的 `serviceaccounts/flink` | `get` |
| 提交、查询、暂停和触发保存点 | `flinkdeployments.flink.apache.org` | `get/list/create/update/delete` |
| 读取保存点结果、清理快照 | `flinkstatesnapshots.flink.apache.org` | `list/delete` |
| 创建或替换镜像凭证、预检 | `secrets` | `get/list/create/update` |
| UI 和诊断 | `services`、`pods`、`events` | Service 和 Pod 的 `get`；Pod 和 Event 的 `list` |
| Pod 日志、REST 端口转发 | `pods/log`、`pods/portforward` | 分别为 `get`、`create` |
| 清理作业资源 | `deployments`、`pods`、`services`、`configmaps` | `delete` |

除第一行外均为作业 Namespace 内的权限。当前保存点触发是更新 FlinkDeployment，
快照由 Operator 管理，不需要为 RayFlow 额外授予快照的 `create/update/patch`。

以下是关键权限检查，不是完整的 RBAC 授权清单。显式指定 RayFlow 运行时实际使用的
KubeConfig，避免误用前面导出的部署管理员凭证；如果两个环境使用不同凭证，应分别验证：

```bash
runtime_kubeconfig=/absolute/path/to/rayflow-runtime-config
job_namespace=flink-dev

kubectl --kubeconfig "$runtime_kubeconfig" auth can-i get \
  customresourcedefinitions.apiextensions.k8s.io/flinkdeployments.flink.apache.org
kubectl --kubeconfig "$runtime_kubeconfig" auth can-i get namespaces/"$job_namespace"
kubectl --kubeconfig "$runtime_kubeconfig" auth can-i get serviceaccounts/flink -n "$job_namespace"

for resource in flinkdeployments.flink.apache.org flinkstatesnapshots.flink.apache.org pods secrets events; do
  kubectl --kubeconfig "$runtime_kubeconfig" auth can-i list "$resource" -n "$job_namespace"
done
for resource in flinkdeployments.flink.apache.org secrets; do
  for verb in get create update; do
    kubectl --kubeconfig "$runtime_kubeconfig" auth can-i "$verb" "$resource" -n "$job_namespace"
  done
done
kubectl --kubeconfig "$runtime_kubeconfig" auth can-i get services -n "$job_namespace"
kubectl --kubeconfig "$runtime_kubeconfig" auth can-i get pods -n "$job_namespace"
kubectl --kubeconfig "$runtime_kubeconfig" auth can-i get pods \
  --subresource=log -n "$job_namespace"
kubectl --kubeconfig "$runtime_kubeconfig" auth can-i create pods \
  --subresource=portforward -n "$job_namespace"
for resource in flinkdeployments.flink.apache.org flinkstatesnapshots.flink.apache.org deployments pods services configmaps; do
  kubectl --kubeconfig "$runtime_kubeconfig" auth can-i delete "$resource" -n "$job_namespace"
done
```

以上检查应返回 `yes`，再在 RayFlow 中执行运行时连接检查。若返回 `no`，由集群管理员
为该运行时凭证补齐对应权限；Operator 和作业账号的 Helm RBAC 不会自动给它授权。

## 10. 在 RayFlow 中验证

### 10.1 准备作业节点和存储

Operator 的 `system=true` 标签只决定控制器的调度位置。默认初始化配置
`scripts/setup-default.sql` 中 Application 运行时的 Pod 模板要求以下标签同时满足（Session 使用下文 worker8 专用配置）：

```bash
kubectl get nodes -l 'env=dev,flink=true,dwd=true,dws=true,ads=true'
```

采用默认模板时至少应有一个符合条件且资源充足的 `Ready` 节点。可以按实际规划给
作业节点添加标签，也可以在 RayFlow 运行时中调整 Pod 模板的 `nodeSelector`：

```bash
kubectl label node <JOB_NODE_NAME> \
  env=dev flink=true dwd=true dws=true ads=true --overwrite
```

默认模板容忍 `env=dev:NoSchedule` 污点；若节点还有其他污点，应检查是否需要匹配的
toleration。生产环境应按实际节点规划配置，不要直接套用开发环境标签。

默认模板挂载 `flink-points-pvc` 到 `/mnt/points`。这只是挂载声明，
`make setup-default` 不会创建 Kubernetes PVC。先检查存储：

```bash
kubectl get storageclass nfs-storage -o yaml
```

该 StorageClass 对应的 NFS provisioner 和后端存储必须已可用；如果尚未安装，先完成
存储部署，或改用环境中支持 `ReadWriteMany` 的 StorageClass。JobManager 和
TaskManager 都需要访问持久化状态目录，不能用各 Pod 独立的临时目录代替。

仓库中的 `flink-points-pvc.yaml` 固定在 `flink` Namespace；先确认其中
`storageClassName` 与当前环境一致，然后分别创建所需 Namespace 的 PVC：

```bash
kubectl apply -f ./flink-points-pvc.yaml

# 复用相同配置创建 flink-dev 的 PVC；仅加 -n 不会覆盖文件中的 namespace。
sed 's/namespace: flink$/namespace: flink-dev/' ./flink-points-pvc.yaml \
  | kubectl apply -f -

kubectl get pvc flink-points-pvc -n flink
kubectl get pvc flink-points-pvc -n flink-dev
```

使用的 PVC 必须为 `Bound`。两个 Namespace 的同名 PVC 是独立资源，不代表共享同一个
底层目录。还应确保 Flink 容器用户对挂载目录有写权限；最终通过成功完成 checkpoint
验证。若改用 S3 状态存储，应同步调整运行时目录、插件和 Pod 模板，移除不再需要的 PVC 挂载。

公共 JAR 可使用独立的 `flink-extra-jars-pvc.yaml`（`nfs-storage`、RWX、申请 5Gi），
不与 checkpoint 数据混放。该文件同样默认使用 `flink` Namespace；开发环境可执行：

```bash
sed 's/namespace: flink$/namespace: flink-dev/' ./flink-extra-jars-pvc.yaml \
  | kubectl apply -f -
kubectl get pvc flink-extra-jars-pvc -n flink-dev
```

创建 PVC 本身不会给运行时增加依赖；按第 10.6.2 节将其挂到 `/opt/flink/lib/rayflow` 后，
标准 Flink 启动脚本会自动递归加载其中的 JAR，无需初始化合并或 `ADD JAR`。
不要覆盖整个 `/opt/flink/lib`。更新公共包后需要安排 Session 和 Gateway
重建生效。NFS 的容量申请不等同于目录硬配额，数据保留行为取决于 PV 和 provisioner 配置。

### 10.2 准备作业镜像和仓库凭证

在 RayFlow 中配置并启用当前租户的镜像仓库凭证，确保构建 Worker 能推送镜像，
所有可能运行作业的节点能拉取镜像。Operator 镜像可以拉取，并不代表作业镜像仓库也可访问。
使用 HTTP 或自签名证书的仓库时，还需按环境配置节点容器运行时的仓库信任。

Kubernetes Application 提交逻辑在作业镜像属于已配置仓库时，会在目标作业 Namespace 自动创建或更新
`image-registry-secret`，并注入 Pod 模板。因此默认流程不需要提前手工创建 Secret，
但运行时凭证必须具备第 9 节的 Secret 权限。

Kubernetes Session 不经过这条作业镜像构建和 Secret 注入链路；启动前需在目标 Namespace
准备拉取凭据，通过 Pod Template 的 `imagePullSecrets` 或 ServiceAccount 引用。

如使用其他仓库，应自行准备对应拉取凭证并配置 `imagePullSecrets`；匿名仓库不需要
拉取凭证时，应移除默认模板中无效的 Secret 引用。提交后可检查 Secret 是否存在，
无需输出凭证内容：

```bash
kubectl get secret image-registry-secret -n flink-dev
```

### 10.3 配置对象存储并验证网络

RayFlow 后端必须配置一个 Kubernetes Pod 可以访问的对象存储地址。不要使用
仅 Docker Compose 内部可解析的 `http://rustfs:9000`，也不要填写 K8s 节点
无法路由的旧宿主机 IP：

将以下配置写入实际运行环境的文件：Compose 生产环境为仓库根目录下的
`deploy/.env`，Compose 开发环境为 `backend/.env`。只在终端赋值不会更新已运行的后端。

```dotenv
RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT=http://<K8S可访问的宿主机IP>:9000
```

`make prod-init` 默认会用本机默认网卡 IP 自动写入该变量，并将 RustFS API
绑定到相同 IP；部署前仍需确认该地址可由 Kubernetes 节点访问。需要保留手工配置时，可执行
`make prod-init AUTO_K8S_S3_ENDPOINT=0`。

本节所有 `make` 和 `docker compose` 命令在 **RayFlow 仓库根目录** 执行。
从 `deploy/kubernetes` 可在独立终端执行 `cd ../..`；原部署终端继续保留在当前目录。
开发环境对应的初始化命令为 `make dev-init AUTO_K8S_S3_ENDPOINT=0`。

修改环境文件后，用对应的一条命令重建后端容器，使环境变量生效（会短暂中断后端服务）：

```bash
# Compose 生产环境
docker compose --env-file deploy/.env -f deploy/docker-compose.yml \
  up -d --no-deps --force-recreate backend
```

```bash
# Compose 开发环境
docker compose --env-file backend/.env -f docker-compose.dev.yml \
  up -d --no-deps --force-recreate backend
```

若同时更改了内置 RustFS 的监听地址或端口，还需通过对应 Compose 配置重新创建
`rustfs` 服务，并重新检查网络可达性。非 Compose 部署应在其实际配置来源设置变量，
并通过相应部署流程使后端加载新配置。

可以从 Operator Pod 初步验证 TCP 连通性：

```bash
kubectl exec -n flink-operator-system deployment/flink-kubernetes-operator \
  -c flink-kubernetes-operator -- \
  bash -lc 'timeout 5 bash -c "</dev/tcp/<K8S可访问的宿主机IP>/9000"'
```

这只验证 Operator Pod 到该地址的 TCP 连通性，不代表对象存储认证、桶权限和
实际作业网络已验证。还需从作业所在网络确认访问，并以作业实际读取对象、成功写入
所配置状态存储作为最终验证；若状态存储使用 PVC，则单独验证 PVC checkpoint。

### 10.4 提交与验收

示例 `k8s-sql-stream-demo` 来自仓库的 `scripts/setup-default.sql`。如果尚未初始化
默认工作空间，可在 **仓库根目录**、目标环境的 Postgres 已运行且数据库迁移完成后执行：

```bash
make setup-default SETUP_TARGET=dev \
  DEV_TEST_KUBECONFIG_PATH=/absolute/path/to/rayflow-runtime-config \
  DEFAULT_K8S_IMAGE='<实际仓库>/<项目>/flink:2.2.1' \
  DEFAULT_IMAGE_REGISTRY_URL='<实际仓库URL>' \
  DEFAULT_IMAGE_REGISTRY_NAMESPACE='<仓库项目>' \
  DEFAULT_IMAGE_REGISTRY_USERNAME='<仓库用户名>' \
  DEFAULT_IMAGE_REGISTRY_PASSWORD='<仓库密码>'
```

替换占位符；Compose 生产环境使用 `SETUP_TARGET=prod`，该参数选择 RayFlow 数据写入
环境，不会把默认作业 Namespace 从 `flink-dev` 改成 `flink`。命令还需要本机 Node.js
来导入 KubeConfig，并使用目标环境的加密配置。
此步骤会初始化或更新默认运行时、仓库及示例，不应当作只读连接检查反复执行；
已有自定义配置时，可保留现有运行时和仓库，在控制台自行创建等价流式示例。

1. 在资源中心创建或检查 Kubernetes Application 运行时，配置第 9 节验证过的 KubeConfig。
2. Namespace 设置为作业命名空间，例如 `flink-dev`。
3. 作业 ServiceAccount 设置为 `flink`；不要填写 Operator 使用的
   `flink-operator`。Namespace 为 `flink-dev` 时，实际使用的是
   `flink-dev/flink`。
4. Flink 版本设置为 `2.2.1`。
5. 执行运行时连接检查。
6. 发布 `k8s-sql-stream-demo`，等待镜像构建并发布成功后再运行。

分别在两个终端观察作业资源（`-w` 会持续占用终端，按 Ctrl+C 结束）。新终端不会
自动继承第 2 节的 `KUBECONFIG`，所以这里显式指定配置路径，替换为实际文件：

```bash
kubectl --kubeconfig /absolute/path/to/kubeconfig \
  get flinkdeployments.flink.apache.org -n flink-dev -w
```

```bash
kubectl --kubeconfig /absolute/path/to/kubeconfig \
  get pods -n flink-dev -w
```

流式示例的验收标准：作业为 `RUNNING / STABLE`，JobManager、TaskManager Pod
全部 Ready，Flink UI 可通过 RayFlow 打开，并至少成功完成一次 checkpoint。
同时检查近期事件没有持续的权限、调度、挂载或拉取镜像错误；仅 Pod 为 Running 不足以
证明作业正常。

```bash
kubectl --kubeconfig /absolute/path/to/kubeconfig \
  get events -n flink-dev --sort-by=.lastTimestamp
```

### 10.5 Kubernetes Application 运行行为说明

RayFlow 会在运行时配置的 checkpoint/savepoint 根目录下自动追加可读的作业目录：

```text
<checkpoint根目录>/<规范化作业名>-j<RayFlow作业ID>/<Flink Job ID>/chk-N
<savepoint根目录>/<规范化作业名>-j<RayFlow作业ID>/savepoint-...
```

不会自动增加 `/k8s/`；只有根目录本身包含该层级时才会保留。
例如采用默认的 `/mnt/points/checkpoints` 和 `/mnt/points/savepoints` 根目录：

```text
file:/mnt/points/checkpoints/k8s-sql-stream-demo-j107/<Flink Job ID>/chk-1
file:/mnt/points/savepoints/k8s-sql-stream-demo-j107/savepoint-...
```

作业 `flinkConfig` 中显式设置的 `execution.checkpointing.dir` 或
`execution.checkpointing.savepoint-dir` 优先，不会被自动目录覆盖。

作业进入 `FINISHED` 后，RayFlow 默认保留 FlinkDeployment 及其 UI 5 分钟，用于查看最终
状态和采集诊断信息；随后自动删除 FlinkDeployment、JobManager Deployment、Pod、Service
和 ConfigMap。可通过 `RAYFLOW_FLINK_K8S_FINISHED_RETENTION_SECONDS` 调整保留时间。

### 10.6 Kubernetes Session 与 SQL Gateway

Session 是新增的共享运行时能力，不替换 Standalone，也不改变 Application 的按作业部署方式。
本节描述当前代码支持；部署前须让实际 RayFlow 后端加载包含此功能的版本。
2026-09-14 已完成 Session / REST 的有限批任务验证。2026-09-15 已在真实 Kubernetes 环境
完成 `k8s-sql-batch-demo` V2 的 Session / SQL Gateway 验证（执行记录 #12，
Flink Job ID `0cc772b9bd18312af6d7d8ad5a7414aa`）：RayFlow 和 Flink 均为 `FINISHED`，
Source 输出及 BlackHole Sink 接收均为 10,000 条，无执行异常；Flink 执行耗时约 35.8 秒。
实际 TaskManager 使用 0.5 CPU / 1 GiB，确认只读挂载 `/opt/flink/lib/rayflow`。
此验收覆盖有限批任务提交、执行和状态回收，不代表已验证所有外部连接器或有状态恢复场景。

#### 10.6.1 创建、启动和选择运行时

1. 完成前文 Operator、Namespace、ServiceAccount、存储和网络准备。
2. 资源中心 → Flink 运行时 → 添加 → 部署模式选择 **Kubernetes Session**。
3. 设置名称（例如 `k8s-session`）、Namespace（例如 `flink-dev`）、作业 ServiceAccount
   `flink`、KubeConfig、Flink 2.x 镜像、JM/TM 资源、Slots 和 Pod Template。
4. 公共依赖由运行时统一提供时，选择 `RUNTIME_MANAGED`，作业不再上传或选择附加依赖。
   当前该模式会跳过作业依赖列表，不是公共包和作业附加包自动混合的模式。
5. 保存只创建数据库记录；点击“启动 Session”才实际创建 Kubernetes 资源。
6. 等待运行时健康；需要 SQL Gateway 时，还必须确认其地址已发现且状态健康。
7. 作业选择部署模式 `Kubernetes Session` 和对应运行时。SQL 支持 REST / SQL Gateway，
   JAR 使用 REST；SQL 的 Session 默认提交通道仍为 REST，不自动修改已有作业。

`make setup-default` 会初始化 `k8s`（Application）、`k8s-session`（Session）及示例。
`k8s-sql-batch-demo` 默认使用 Session / SQL Gateway，运行前需确保 Gateway 就绪；`k8s-sql-stream-demo` 仍使用 Application。
初始化不会启动 Session，也不会创建 PVC。默认 Session 固定到 `k8s-worker8`，
通过 `kubernetes.io/hostname` 选择节点，并容忍 `env=k8s-session:NoSchedule`。
JM 为 1 CPU / 2 GiB，每个 TM 为 8 CPU / 7 GiB、4 Slots；规划 3 个 TM，共 12 Slots。
初始化 Gateway 请求 1 CPU / 2 GiB，上限 2 CPU / 2 GiB，堆 1024 MiB。
三个 TM 时总请求为 26 CPU / 25 GiB；需核对节点可分配资源和其他 Pod 开销。
新建默认运行时设置“最大 TaskManager 数量”为 3，以 `slotmanager.number-of-slots.max=12` 限制当前统一规格批任务容量。已有运行时默认不限制，修改需停止并重新启动 Session；这不是任务排队，也不保证超额批任务能可靠等待。
Session 默认使用 `RUNTIME_MANAGED`，将 `flink-extra-jars-pvc` 只读挂载到 `/opt/flink/lib/rayflow`；
需提前在 `flink-dev`（或实际目标命名空间）创建 PVC 并准备所需 JAR。Application 模板不增加此挂载。
新建 Session 默认勾选随 Session 启动 Gateway，初始化本身不会启动 Gateway。
重复执行保留已有 `k8s` / `k8s-session` 的规格、模板、Gateway 设置、状态和已保存的 kubeconfig。

Gateway 额外使用一个独立 Pod，默认请求 0.25 CPU / 1024 MiB，限制 0.5 CPU / 1024 MiB，Java 堆上限 512 MiB。
这些资源可在表单或“更多 → Gateway 资源配置”中修改。独立配置保存不重启任何 Pod；
关闭 Gateway 并等待停止后再启动，才应用新资源，不需要停止 Session。请求不得超过上限，
JVM 堆必须为非堆内存留至少 128 MiB（实际 SQL 负载可能需要更多）。应用配置需具备 Deployments patch/update 权限。
它不占用 TaskManager Slot，也不是每提交一个作业就创建一个 Gateway。多个作业共享 JM，
TaskManager 数量由 Slot 需求和资源配置决定；单个任务完成后 Session 不自动销毁。

资源命名如下（名称中的 ID 来自租户和运行时，不是运行时显示名称）：

```text
FlinkDeployment:        rayflow-session-t<tenantId>-r<runtimeId>
REST Service:          rayflow-session-t<tenantId>-r<runtimeId>-rest
Gateway Deployment:    rayflow-session-t<tenantId>-r<runtimeId>-sql-gateway
Gateway Service:       rayflow-session-t<tenantId>-r<runtimeId>-sql-gateway
```

Gateway 与 Session 使用同一 Flink 镜像，镜像需包含 SQL Gateway 启动脚本、JAR、连接器和
所需文件系统插件。Gateway 连接集群内部 REST Service；RayFlow 后端通过自动发现的
Gateway 地址访问。ClusterIP 要求后端能访问 Service DNS；NodePort 当前采用 kubeconfig
API Server 主机和分配的端口，该主机必须实际能访问 NodePort。REST 和 Gateway 端口不同，
LoadBalancer 地址也分别分配。Gateway 未配置认证，应限制在受信任私网，不能直接暴露公网。

在第 9 节权限检查之外，使用 **RayFlow 运行时实际凭据** 检查：

```bash
runtime_kubeconfig=/absolute/path/to/rayflow-runtime-config
job_namespace=flink-dev
for resource in deployments.apps services; do
  for verb in get create; do
    kubectl --kubeconfig "$runtime_kubeconfig" auth can-i "$verb" "$resource" -n "$job_namespace"
  done
done
```

#### 10.6.2 公共 lib PVC 和 Pod Template

先按第 10.1 节创建同一 Namespace 的 `flink-points-pvc` 和 `flink-extra-jars-pvc`，确认均为 `Bound`。
该命名表示额外公共 JAR，不替换整个 Flink lib。已有其他名称的 PVC 不会自动重命名或迁移数据；
复用已有卷时，将下面模板的 `claimName` 改为实际名称，不要为更名删除原 PVC。
将公共 JAR 放到 lib PVC 根目录；PVC 的创建和 JAR 上传是两件事，RayFlow 不会自动填充这个卷。
需要跨节点共享时使用 RWX 存储。不要把公共 JAR 与 checkpoint 数据放在同一个目录。

下面模板将自定义公共 JAR 直接挂到 `/opt/flink/lib/rayflow`，保留 `/opt/flink/lib` 下
其他镜像自带包。Flink 2.2.1 标准启动脚本会递归扫描 lib 子目录中的 `.jar`，JM、TM 和
SQL Gateway 启动时自动加入 classpath，**无需 initContainer、emptyDir 合并或 `ADD JAR`**。
这是启动时加载，不是热加载；自定义镜像应保留标准 Flink 启动流程和默认 lib 路径。
实现依据：[Flink 2.2.1 constructFlinkClassPath](https://github.com/apache/flink/blob/release-2.2.1/flink-dist/src/main/flink-bin/bin/config.sh#L18-L42)。

示例保留默认开发环境的五个节点标签，全部条件需同时满足；共享 Session
若不需要按业务分层限制，可移除 `dwd/dws/ads`，但仍须确认存在符合剩余条件的节点。

```yaml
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
        - name: flink-points-pvc
          mountPath: /mnt/points
        - name: flink-extra-jars-pvc
          mountPath: /opt/flink/lib/rayflow
          readOnly: true
  volumes:
    - name: flink-points-pvc
      persistentVolumeClaim:
        claimName: flink-points-pvc
    - name: flink-extra-jars-pvc
      persistentVolumeClaim:
        claimName: flink-extra-jars-pvc
  imagePullSecrets:
    - name: image-registry-secret
```

- Gateway 继承 Pod Template 的卷、调度、主容器环境变量和挂载，JM/TM/Gateway 因而使用
  同一公共 lib PVC；其他 sidecar 不会复制到 Gateway。Gateway 自身仍使用专用启动命令。
- 挂载会遮住镜像原有 `/opt/flink/lib/rayflow` 子目录；如果那里已有必需包，须先补齐到 PVC。
  本方案不做自动去重，应检查公共 JAR 与镜像其他 lib 的版本冲突，不要额外放入 Flink 核心包。
- 此模板只处理公共 lib，不负责安装文件系统插件。Flink 镜像 `/opt/flink/opt` 中自带的插件，
  通过 `ENABLE_BUILT_IN_PLUGINS` 启用；其他插件仍须放入镜像或挂载到 `/opt/flink/plugins`，
  不能依赖普通 `ADD JAR` 安装。
- 容器以只读方式挂载公共包，仍需确保 Flink 用户对 JAR 有读取权限、对目录有遍历权限。
- 不要在线覆盖公共包：新扩容或重建的 TM 会重新扫描 JAR，可能与旧 Pod 使用不同版本。
  使用不可变的版本化依赖目录或 PVC，并在受控维护窗口统一更新；不要仅重启 Gateway。

#### 10.6.3 Checkpoint、恢复与安全启停

运行时可配置以下共享根目录；Pod Template 必须把对应持久卷挂到所有所需进程的同一路径：

```text
Checkpoint: file:///mnt/points/checkpoints/k8s-session
Savepoint:  file:///mnt/points/savepoints/k8s-session
```

Session 作业（REST 或 SQL Gateway）与第 10.5 节 Application 一样，会在运行时配置的
checkpoint/savepoint 根目录下自动追加 `<规范化作业名>-j<RayFlow作业ID>`，Flink 再按 Flink Job ID
创建 checkpoint 子目录：

```text
<checkpoint根目录>/<作业名>-j<ID>/<Flink Job ID>/chk-N
<savepoint根目录>/<作业名>-j<ID>/savepoint-...
```

集群或作业配置中显式设置 `execution.checkpointing.dir` 或
`execution.checkpointing.savepoint-dir` 时，该值优先并保留原值，不自动追加作业名目录；SQL 中显式的
`SET` 语句也可覆盖自动目录。不要关闭 `execution.checkpointing.create-subdir` 后让多个作业写同一目录。
配置目录不等于启用周期 checkpoint，流作业还需在高级 Flink 配置或 SQL 中设置
`execution.checkpointing.interval`。下面仅为轻量流式验收示例，非所有任务的调优值：

```json
{
  "execution.checkpointing.interval": "120s",
  "execution.checkpointing.num-retained": "5"
}
```

后端统一使用 `execution.checkpointing.num-retained`；兼容旧键输入，若新旧键同时存在则新键优先。
SQL Gateway 的 INSERT 作业会在提交前透传页面选择的 Savepoint，覆盖 SQL 中的恢复路径设置；
仍需通过实际作业验证状态兼容性，参数透传不等于恢复成功。Session 未自动配置 Kubernetes HA；文件仍在不代表 JM 故障或整个
Session 重建后作业会自动恢复。迁移或升级有状态任务前必须验证完整恢复链路。

- 停止一个作业不停止共享 Session 或 Gateway。停止整个运行时会影响所有共享作业和查询，
  必须先安排维护、确认状态保存和恢复方案，并停止外部客户端继续提交。
- RayFlow 通过运行时行锁、平台执行记录和 Flink REST 检查阻止停止仍有活跃作业的 Session；
  REST 不可达或状态不明确时拒绝停止，不会自动替用户取消作业。
- 停止后删除 Session FlinkDeployment，由 ownerReference 回收配套 Gateway 资源。
  Gateway 查询会话和临时 Catalog 会关闭；不会删除预先创建的 lib/checkpoint PVC。
- PV 的 `reclaimPolicy` 与 NFS provisioner 的 `onDelete` 是两个层次。例如 PV 为 `Delete`
  但 NFS StorageClass 为 `onDelete: retain` 时，PV 对象被回收，插件保留数据目录。
  实际行为应核对当前 StorageClass，不能只看 PV 字段，也不能把保留策略当作备份。
- Gateway 支持独立关闭：将其 Deployment 缩容为 0，保留 Service/NodePort，不停止 Session、JM/TM，也不调用作业取消接口；REST 提交继续可用。关闭会断开 Gateway 查询会话，可能中断预览和查询，提交中的作业会阻止关闭；外部客户端需自行协调。再次启动恢复为 1 个副本，检查或补齐资源不会自动恢复主动关闭的 Gateway。后端凭据需要 `deployments/scale` 的读取和更新权限。
- Session 为 `RUNNING` 时，右侧“操作 → 更多（三个点）”按状态显示 Gateway 操作：`NOT_CONFIGURED` / `STOPPED` 显示“启动 SQL Gateway”，其他状态显示“检查 SQL Gateway”；`UNREACHABLE` 额外显示“补齐 Gateway 资源”。Gateway 已正常运行时提供“关闭 SQL Gateway”，不会显示启动/补齐按钮。补齐仅创建缺失资源，不替换 JobManager；
  若要修改镜像、Pod Template 或公共 lib，仍需受控停机后统一重建。

#### 10.6.4 验收与排障

表单可勾选“随 Session 启动 SQL Gateway”（旧配置默认启用）。只通过 REST 提交时可取消勾选，
启动 Session 不会创建 Gateway Pod；后续仍可在“操作 → 更多”中独立维护 Gateway。
选项仅作用于下次启动，保存不会立即启停已有 Gateway；修改运行时配置仍遵循先停止 Session 的保护规则。

以下命令只读；替换配置路径和运行时 ID。示例租户为 1、运行时 ID 为 6：

```bash
runtime_kubeconfig=/absolute/path/to/rayflow-runtime-config
job_namespace=flink-dev
session_name=rayflow-session-t1-r6

kubectl --kubeconfig "$runtime_kubeconfig" -n "$job_namespace" get flinkdeployment "$session_name"
kubectl --kubeconfig "$runtime_kubeconfig" -n "$job_namespace" get deployment "${session_name}-sql-gateway"
kubectl --kubeconfig "$runtime_kubeconfig" -n "$job_namespace" get service \
  "${session_name}-rest" "${session_name}-sql-gateway"
kubectl --kubeconfig "$runtime_kubeconfig" -n "$job_namespace" get pods -l "app=$session_name"
kubectl --kubeconfig "$runtime_kubeconfig" -n "$job_namespace" get pods \
  -l 'rayflow.io/runtime-id=6,rayflow.io/tenant-id=1,rayflow.io/component=sql-gateway'
kubectl --kubeconfig "$runtime_kubeconfig" -n "$job_namespace" logs \
  "deployment/${session_name}-sql-gateway" -c sql-gateway --tail=100
```

验收至少覆盖：REST 批任务正常结束、SQL Gateway 有限 INSERT 任务正常结束、公共 JAR 实际
可用、流作业连续成功完成 checkpoint，以及批准的维护窗口内的恢复和启停验证。每次使用
明确的测试作业，不要批量取消现有作业；批任务 `FINISHED` 不代表流式 checkpoint 已验收。

- `Pending`：检查全部节点标签、资源余量、污点、PVC 是否 Bound 及跨节点访问模式。
- `ClassNotFoundException` / `NoSuchMethodError`：核对 JM/TM/Gateway 的 lib 挂载、JAR 权限、
  依赖是否齐全及版本冲突，确认所有进程都在同一批公共包准备完成后启动。
- Gateway 持续启动中：检查镜像是否包含 SQL Gateway、Flink ConfigMap 是否生成、容器日志。
- REST 健康但 Gateway 不可用：分别检查其 Deployment、Service、独立端口和后端网络。
  Gateway 故障不阻止原有 REST 通道；不要为修复 Gateway 擅自重启共享 JM。
- 停止后持续 `STOPPING`：检查 Gateway 残留资源、ownerReference 和垃圾回收；同名外部资源
  不会被自动接管或删除，不应通过强制删除未知资源绕过校验。

更多实现说明见 [Kubernetes Session](../../docs/kubernetes-session.md)。

## 11. 常见问题

### Operator Pod Pending

检查目标节点标签和 Pod 调度事件：

```bash
kubectl get nodes -l 'system=true'
kubectl describe pod -n flink-operator-system \
  -l app.kubernetes.io/name=flink-kubernetes-operator
```

### ImagePullBackOff

先根据报错 Pod 所在 Namespace 区分 Operator 镜像与作业镜像：

```bash
# Operator Pod
kubectl describe pod -n flink-operator-system \
  -l app.kubernetes.io/name=flink-kubernetes-operator

# 作业 Pod，替换为实际报错名称
kubectl describe pod <JOB_POD_NAME> -n flink-dev
```

根据 Events 区分镜像不存在、认证失败、证书错误或网络不通。Operator 镜像检查
第 6.2 节的仓库地址；作业镜像按第 10.2 节检查发布结果、拉取凭证及节点仓库信任配置。

### Operator 日志出现 `nodes is forbidden`

按第 9 节验证 Operator 的 `list nodes` 权限。若返回 `no`，重新应用
[第 6.1 节的节点权限清单](#61-提前创建集群级节点读取权限)，再验证实际节点列表读取。
在本文的 `watchNamespaces` 配置下，仅开启 Helm 的 `nodesRule.create` 无法修复。

无需重启 Operator 或作业。已有 Warning 会保留一段时间，应观察是否还有新的同类报错。

### Webhook 或证书错误

```bash
kubectl get pods -n cert-manager
kubectl get issuer,certificate,certificaterequest -n flink-operator-system
kubectl get events -n flink-operator-system --sort-by=.lastTimestamp
```

### RayFlow 仍提示不支持 v2_2

按第 9 节检查当前集群 CRD 枚举，必须包含 `v2_2`。若缺失，先确认连接的集群和
安装的 Chart 版本；如果实际是在升级已有 Operator，应使用对应升级流程，本文的全新
安装步骤不涵盖旧 CRD 升级。

### Overlapping key prefixes detected

如果 Operator 报错：

```text
Overlapping key prefixes detected (fs.s3a.endpoint -> fs.s3a.endpoint.region)
```

说明 RayFlow 后端仍在生成 Flink 2.x 不兼容的旧 `fs.s3a.*` 配置。Flink
K8s Application Manifest 中只应注入下面这些 S3 插件配置：

```text
s3.endpoint
s3.access-key
s3.secret-key
s3.region
s3.path.style.access
```

更新 RayFlow 后端后重新提交作业，并检查生成的 Manifest 中不存在
`fs.s3a.*`。

启用镜像自带的 S3 文件系统插件时，在 Pod Template 的 `flink-main-container.env` 中设置：

```yaml
- name: ENABLE_BUILT_IN_PLUGINS
  value: flink-s3-fs-hadoop-2.2.1.jar
```

多个内置插件 JAR 文件名用分号分隔，例如
`flink-s3-fs-hadoop-2.2.1.jar;flink-s3-fs-presto-2.2.1.jar`。Worker 构建 Application
作业镜像时不会预先链接这些插件，统一由 Pod Template 环境变量启用，避免重复加载。
Flink 入口脚本会在进程启动前把 JAR 从 `/opt/flink/opt` 链接到插件目录。RayFlow 生成
Kubernetes Session 和 Application Manifest 时，会按所选运行时的 Flink 版本调整
`flink-s3-fs-hadoop` / `flink-s3-fs-presto` JAR 名称中的版本号；Pod Template 可以复用，
无需随运行时版本逐个修改。每个实际运行镜像（包括 Application 作业镜像）仍须包含对应版本的
JAR 和标准 `/docker-entrypoint.sh`。修改运行时 Pod Template 会重建 Session Pod；已有
Application FlinkDeployment 需重新部署后才会使用新模板。
