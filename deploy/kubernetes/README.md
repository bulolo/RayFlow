# RayFlow Kubernetes 运行环境全新部署

本文记录从空白 Kubernetes 集群部署 RayFlow K8s Application 运行环境的
完整过程，包括：

1. 检查和准备节点标签。
2. 安装 cert-manager `v1.21.1`。
3. 安装 Flink Kubernetes Operator `1.15.0`。
4. 验证 CRD、Webhook、RBAC 和 RayFlow Flink 2.2.1 作业。

本文只描述全新安装，不包含旧版本升级。Operator Chart 相关命令统一在
`deploy/kubernetes` 目录执行。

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

先显式选择目标集群。以下为当前 data-center 环境的配置路径，其他环境请替换为
对应文件；后续 `kubectl` 和 `helm` 命令都在同一终端执行，使用该 `KUBECONFIG`：

```bash
export KUBECONFIG=/Users/junyao/.kube/data-center-config
kubectl config current-context
kubectl config view --minify -o jsonpath='{.clusters[0].cluster.server}{"\n"}'
```

当前 data-center 环境的 API 地址应为 `https://192.168.103.170:6443`。
确认目标集群正确后继续：

```bash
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

使用 NodePort 暴露 Flink REST Service 时，Operator 需要集群级 `list nodes`
权限。Chart `1.15.0` 在设置 `watchNamespaces={flink,flink-dev}` 后会生成
命名空间级 `Role/RoleBinding`；即使设置 `rbac.nodesRule.create=true`，节点规则也只会
加入这些 Role，无法对集群级的 Node 资源授权。

因此，首次安装必须先应用同目录的 [flink-operator-node-reader.yaml](./flink-operator-node-reader.yaml)：

```bash
kubectl apply -f ./flink-operator-node-reader.yaml
```

确认执行成功后再安装 Helm release。该清单只授予 `list nodes`，绑定到
`flink-operator-system/flink-operator`，同时供两个作业 Namespace 使用。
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

RayFlow 通过后端代理统一访问所有部署模式的 Flink UI，浏览器不会直接访问 Docker 内部
地址或 Kubernetes Service。Kubernetes Application 运行时使用配置中的 KubeConfig 建立
REST Service 端口转发；该凭证在作业 Namespace 中还需要以下权限：

- 读取 `services` 和 `pods`；
- 创建 `pods/portforward`；
- 删除 `flinkdeployments`、`flinkstatesnapshots`、`deployments`、`pods`、`services` 和 `configmaps`。

可使用与 RayFlow 运行时相同的 KubeConfig 检查关键权限：

```bash
kubectl auth can-i get services -n flink-dev
kubectl auth can-i create pods/portforward -n flink-dev
kubectl auth can-i delete deployments -n flink-dev
kubectl auth can-i delete services -n flink-dev
kubectl auth can-i delete flinkdeployments.flink.apache.org -n flink-dev
```

## 10. 在 RayFlow 中验证

RayFlow 后端必须配置一个 Kubernetes Pod 可以访问的对象存储地址。不要使用
仅 Docker Compose 内部可解析的 `http://rustfs:9000`，也不要填写 K8s 节点
无法路由的旧宿主机 IP：

```bash
RAYFLOW_ARTIFACT_S3_K8S_ENDPOINT=http://<K8S可访问的宿主机IP>:9000
```

`make prod-init` 默认会用本机默认网卡 IP 自动写入该变量，并将 RustFS API
绑定到相同 IP；部署前仍需确认该地址可由 Kubernetes 节点访问。需要保留手工配置时，可执行
`make prod-init AUTO_K8S_S3_ENDPOINT=0`。

可以从 Operator Pod 验证 TCP 连通性：

```bash
kubectl exec -n flink-operator-system deployment/flink-kubernetes-operator \
  -c flink-kubernetes-operator -- \
  bash -lc 'timeout 5 bash -c "</dev/tcp/<K8S可访问的宿主机IP>/9000"'
```

1. 在资源中心创建或检查 Kubernetes Application 运行时。
2. Namespace 设置为作业命名空间，例如 `flink-dev`。
3. 作业 ServiceAccount 设置为 `flink`；不要填写 Operator 使用的
   `flink-operator`。Namespace 为 `flink-dev` 时，实际使用的是
   `flink-dev/flink`。
4. Flink 版本设置为 `2.2.1`。
5. 执行运行时连接检查。
6. 发布并运行 `k8s-sql-stream-demo`。

RayFlow 会在运行时配置的 checkpoint/savepoint 根目录下自动追加可读的作业目录：

```text
checkpoints/k8s/<规范化作业名>-j<RayFlow作业ID>/<Flink Job ID>/chk-N
savepoints/k8s/<规范化作业名>-j<RayFlow作业ID>/savepoint-...
```

例如：

```text
file:/mnt/points/checkpoints/k8s-sql-stream-demo-j107/<Flink Job ID>/chk-1
file:/mnt/points/savepoints/k8s-sql-stream-demo-j107/savepoint-...
```

`make setup-default` 默认将共享 PVC `flink-points-pvc` 挂载到 `/mnt/points`，并使用
`file:///mnt/points/checkpoints`、`file:///mnt/points/savepoints` 作为根路径。其他运行时仍可按
实际存储方案配置 S3 或其他 Flink 支持的文件系统。

作业 `flinkConfig` 中显式设置的 `execution.checkpointing.dir` 或
`execution.checkpointing.savepoint-dir` 优先，不会被自动目录覆盖。

观察作业资源：

```bash
kubectl get flinkdeployments.flink.apache.org -n flink-dev -w
kubectl get pods -n flink-dev -w
```

作业进入 `FINISHED` 后，RayFlow 默认保留 FlinkDeployment 及其 UI 5 分钟，用于查看最终
状态和采集诊断信息；随后自动删除 FlinkDeployment、JobManager Deployment、Pod、Service
和 ConfigMap。可通过 `RAYFLOW_FLINK_K8S_FINISHED_RETENTION_SECONDS` 调整保留时间。

新建 FlinkDeployment 的 `spec.flinkVersion` 应为 `v2_2`，不再出现：

```text
Unsupported value: "v2_2"
```

## 11. 常见问题

### Operator Pod Pending

检查目标节点标签和 Pod 调度事件：

```bash
kubectl get nodes -l 'system=true'
kubectl describe pod -n flink-operator-system \
  -l app.kubernetes.io/name=flink-kubernetes-operator
```

### ImagePullBackOff

```bash
kubectl describe pod -n flink-operator-system \
  -l app.kubernetes.io/name=flink-kubernetes-operator
```

确认节点可以拉取 `ghcr.m.daocloud.io/apache/flink-kubernetes-operator:1.15.0`。

### Operator 日志出现 `nodes is forbidden`

使用 NodePort 暴露 Flink REST Service 时，Operator 需要读取 Node。先确认权限：

```bash
kubectl auth can-i list nodes \
  --as=system:serviceaccount:flink-operator-system:flink-operator
```

如果返回 `no`，应用第 6.1 节的独立 RBAC 清单：

```bash
kubectl apply -f ./flink-operator-node-reader.yaml

kubectl auth can-i list nodes \
  --as=system:serviceaccount:flink-operator-system:flink-operator

kubectl get nodes -o name \
  --as=system:serviceaccount:flink-operator-system:flink-operator
```

权限检查应返回 `yes`，且节点列表读取成功。无需重启 Operator 或 Flink 作业。
在本文的 `watchNamespaces` 配置下，仅通过 Helm 开启 `nodesRule.create` 不能解决
该问题；不要将其作为修复步骤。

已有 Warning 事件不会立即消失，应检查是否还产生新的同类报错。这个权限属于
Operator 的集群级权限，不需要针对 `flink`、`flink-dev` 分别创建绑定；某个
Namespace 暂无事件或作业仍为 `RUNNING`，不能代替上述权限验证。

### Webhook 或证书错误

```bash
kubectl get pods -n cert-manager
kubectl get issuer,certificate,certificaterequest -n flink-operator-system
kubectl get events -n flink-operator-system --sort-by=.lastTimestamp
```

### RayFlow 仍提示不支持 v2_2

检查当前 CRD 枚举。全新安装的 1.15.0 CRD 必须包含 `v2_2`：

```bash
kubectl get crd flinkdeployments.flink.apache.org \
  -o jsonpath='{.spec.versions[?(@.storage==true)].schema.openAPIV3Schema.properties.spec.properties.flinkVersion.enum}{"\n"}'
```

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
