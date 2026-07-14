# RayFlow Kubernetes 运行环境全新部署

本文记录从空白 Kubernetes 集群部署 RayFlow K8s Application 运行环境的
完整过程，包括：

1. 检查和准备节点标签、taint。
2. 安装 cert-manager `v1.8.2`。
3. 安装 Flink Kubernetes Operator `1.15.0`。
4. 验证 CRD、Webhook、RBAC 和 RayFlow Flink 2.2.1 作业。

本文只描述全新安装，不包含旧版本升级。所有命令均在 RayFlow 仓库根目录
执行。

## 1. 部署版本

| 组件 | 版本 | 说明 |
| --- | --- | --- |
| Kubernetes | `1.24.4` | 当前目标集群版本 |
| Helm | `3.x` | Kubernetes 包管理工具 |
| cert-manager | `v1.8.2` | 为 Operator Webhook 签发证书 |
| Flink Kubernetes Operator | `1.15.0` | 支持 Flink 2.2.x 和 `v2_2` CRD |
| Flink | `2.2.1` | RayFlow K8s Application 作业运行时 |

Operator Helm 包已保存到仓库：

```text
deploy/kubernetes/flink-kubernetes-operator-1.15.0-helm.tgz
```

## 2. 检查 Kubernetes 和 Helm

```bash
kubectl version
helm version
kubectl get nodes -o wide
```

确认集群可访问，并且目标节点处于 `Ready` 状态。

## 3. 准备节点标签和 taint

cert-manager 组件限制在同时具有以下标签的节点：

```text
env=prod
system=true
kubernetes.io/os=linux
```

Flink Operator 限制在同时具有以下标签的节点：

```text
env=prod
data-center=true
```

检查符合条件的节点：

```bash
kubectl get nodes -l 'env=prod,system=true,kubernetes.io/os=linux'
kubectl get nodes -l 'env=prod,data-center=true'
```

两条命令都至少要返回一个 `Ready` 节点，否则对应 Pod 会一直处于
`Pending`。

如果节点尚未设置标签，可按实际节点名称执行：

```bash
kubectl label node <NODE_NAME> env=prod --overwrite
kubectl label node <NODE_NAME> system=true --overwrite
kubectl label node <NODE_NAME> data-center=true --overwrite
```

如果生产节点配置了下面的 taint：

```bash
kubectl taint node <NODE_NAME> env=prod:NoSchedule
```

后续 Helm 命令已经为 cert-manager 和 Operator 配置对应 toleration。

## 4. 安装 cert-manager

添加 Jetstack Helm 仓库：

```bash
helm repo add jetstack https://charts.jetstack.io
helm repo update jetstack
```

安装 cert-manager `v1.8.2`。命令同时创建 cert-manager CRD，并按目标集群
的节点限制配置 toleration：

```bash
helm install cert-manager jetstack/cert-manager \
  --namespace cert-manager \
  --create-namespace \
  --version v1.8.2 \
  --set installCRDs=true \
  --set nodeSelector.env=prod \
  --set-string nodeSelector.system=true \
  --set 'nodeSelector.kubernetes\.io/os=linux' \
  --set 'tolerations[0].key=env' \
  --set 'tolerations[0].operator=Equal' \
  --set 'tolerations[0].value=prod' \
  --set 'tolerations[0].effect=NoSchedule' \
  --set webhook.nodeSelector.env=prod \
  --set-string webhook.nodeSelector.system=true \
  --set 'webhook.nodeSelector.kubernetes\.io/os=linux' \
  --set 'webhook.tolerations[0].key=env' \
  --set 'webhook.tolerations[0].operator=Equal' \
  --set 'webhook.tolerations[0].value=prod' \
  --set 'webhook.tolerations[0].effect=NoSchedule' \
  --set cainjector.nodeSelector.env=prod \
  --set-string cainjector.nodeSelector.system=true \
  --set 'cainjector.nodeSelector.kubernetes\.io/os=linux' \
  --set 'cainjector.tolerations[0].key=env' \
  --set 'cainjector.tolerations[0].operator=Equal' \
  --set 'cainjector.tolerations[0].value=prod' \
  --set 'cainjector.tolerations[0].effect=NoSchedule' \
  --set startupapicheck.nodeSelector.env=prod \
  --set-string startupapicheck.nodeSelector.system=true \
  --set 'startupapicheck.tolerations[0].key=env' \
  --set 'startupapicheck.tolerations[0].operator=Equal' \
  --set 'startupapicheck.tolerations[0].value=prod' \
  --set 'startupapicheck.tolerations[0].effect=NoSchedule' \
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
  deploy/kubernetes/flink-kubernetes-operator-1.15.0-helm.tgz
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
  deploy/kubernetes/flink-kubernetes-operator-1.15.0-helm.tgz
```

## 6. 安装 Flink Kubernetes Operator

Operator 安装到 `data-center` 命名空间。官方包和包内 values 保持不变，
通过 `helm install --set` 设置目标环境所需的镜像、节点调度和 RBAC 配置：

```bash
helm install flink-kubernetes-operator \
  deploy/kubernetes/flink-kubernetes-operator-1.15.0-helm.tgz \
  --namespace data-center \
  --create-namespace \
  --set image.repository=apache/flink-kubernetes-operator \
  --set image.tag=1.15.0 \
  --set operatorPod.nodeSelector.env=prod \
  --set-string operatorPod.nodeSelector.data-center=true \
  --set 'operatorPod.tolerations[0].key=env' \
  --set 'operatorPod.tolerations[0].operator=Equal' \
  --set 'operatorPod.tolerations[0].value=prod' \
  --set 'operatorPod.tolerations[0].effect=NoSchedule' \
  --set rbac.nodesRule.create=true \
  --wait \
  --timeout 10m
```

安装参数的作用：

- 使用 `apache/flink-kubernetes-operator:1.15.0` 镜像。
- Operator Pod 只调度到 `env=prod,data-center=true` 节点。
- 容忍 `env=prod:NoSchedule` taint。
- 创建 Node 读取权限，支持 Flink REST Service 使用 NodePort。
- 默认监听所有命名空间，可管理 `flink-dev` 等命名空间中的作业。
- Operator 和作业 ServiceAccount 分别为 `flink-operator`、`flink`。

首次安装会创建以下 Flink CRD：

- `FlinkDeployment`
- `FlinkSessionJob`
- `FlinkStateSnapshot`
- `FlinkBlueGreenDeployment`

## 7. 验证 Operator

查看 Helm release 和 Deployment：

```bash
helm status flink-kubernetes-operator -n data-center

kubectl rollout status deployment/flink-kubernetes-operator \
  -n data-center \
  --timeout=5m

kubectl get deployment,pod -n data-center \
  -l app.kubernetes.io/name=flink-kubernetes-operator \
  -o wide
```

确认镜像、节点选择和 toleration：

```bash
kubectl get deployment flink-kubernetes-operator \
  -n data-center \
  -o jsonpath='{.spec.template.spec.containers[*].image}{"\n"}{.spec.template.spec.nodeSelector}{"\n"}{.spec.template.spec.tolerations}{"\n"}'
```

检查 Operator 日志：

```bash
kubectl logs deployment/flink-kubernetes-operator \
  -n data-center \
  -c flink-kubernetes-operator \
  --tail=200
```

## 8. 验证 Webhook 证书

Operator Chart 会创建自签名 Issuer 和 Certificate，cert-manager 负责签发
Webhook Secret：

```bash
kubectl get issuer,certificate,certificaterequest -n data-center
kubectl get secret webhook-server-cert -n data-center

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
  --as=system:serviceaccount:data-center:flink-operator \
  --all-namespaces

kubectl auth can-i list nodes \
  --as=system:serviceaccount:data-center:flink-operator
```

两条命令都应返回 `yes`。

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
kubectl exec -n data-center deployment/flink-kubernetes-operator \
  -c flink-kubernetes-operator -- \
  bash -lc 'timeout 5 bash -c "</dev/tcp/<K8S可访问的宿主机IP>/9000"'
```

1. 在资源中心创建或检查 Kubernetes Application 运行时。
2. Namespace 设置为作业命名空间，例如 `flink-dev`。
3. Flink 版本设置为 `2.2.1`。
4. 执行运行时连接检查。
5. 发布并运行 `flink-k8s-sql-datagen-demo`。

RayFlow 会在运行时配置的 checkpoint/savepoint 根目录下自动追加可读的作业目录：

```text
checkpoints/k8s/<规范化作业名>-j<RayFlow作业ID>/<Flink Job ID>/chk-N
savepoints/k8s/<规范化作业名>-j<RayFlow作业ID>/savepoint-...
```

例如：

```text
s3://rayflow-artifacts/checkpoints/k8s/flink-k8s-sql-datagen-demo-j4/<Flink Job ID>/chk-1
s3://rayflow-artifacts/savepoints/k8s/flink-k8s-sql-datagen-demo-j4/savepoint-...
```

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

检查目标节点标签和 taint：

```bash
kubectl get nodes -l 'env=prod,data-center=true'
kubectl describe pod -n data-center \
  -l app.kubernetes.io/name=flink-kubernetes-operator
```

### ImagePullBackOff

```bash
kubectl describe pod -n data-center \
  -l app.kubernetes.io/name=flink-kubernetes-operator
```

确认节点可以拉取 `apache/flink-kubernetes-operator:1.15.0`。

### Operator 日志出现 `nodes is forbidden`

使用 NodePort 暴露 Flink REST Service 时，Operator 需要读取 Node。先确认权限：

```bash
kubectl auth can-i list nodes \
  --as=system:serviceaccount:data-center:flink-operator
```

如果返回 `no`，使用仓库内的官方 Chart 补上 `nodesRule`，无需单独维护 RBAC
清单：

```bash
helm upgrade flink-kubernetes-operator \
  deploy/kubernetes/flink-kubernetes-operator-1.15.0-helm.tgz \
  --namespace data-center \
  --reuse-values \
  --set rbac.nodesRule.create=true \
  --wait \
  --timeout 10m
```

再次执行权限检查应返回 `yes`。

### Webhook 或证书错误

```bash
kubectl get pods -n cert-manager
kubectl get issuer,certificate,certificaterequest -n data-center
kubectl get events -n data-center --sort-by=.lastTimestamp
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
