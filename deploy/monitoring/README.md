# Flink PodMonitor 部署说明

本目录存放 Flink 监控部署说明和下载文件。[`flink-podmonitor.yaml`](./flink-podmonitor.yaml) 为 Flink JobManager 和 TaskManager 配置 Prometheus 抓取。它选择 `flink`、`flink-dev` 命名空间中带有 `type=flink-native-kubernetes` 标签的 Pod，每 30 秒抓取 Pod 上名为 `prometheus` 的端口（9249）的 `/metrics`。

[`flink-job-monitoring.json`](./flink-job-monitoring.json) 是对应的 Grafana Dashboard。生产构建 RayFlow Admin 镜像时，Dockerfile 会把本目录中的 Dashboard 和 PodMonitor YAML 复制到前端 `public/downloads`，下载 URL 仍为 `/downloads/<文件名>`。本 README 仅作为部署说明保留在 `deploy/monitoring`。

## 部署前准备

确认 kube-prometheus-stack 已部署在 `monitoring` 命名空间，Prometheus Operator 会选择带有 `release=prometheus-stack` 标签的 PodMonitor。

### 1. 启用 Flink Prometheus Reporter

JM 和 TM 使用的 Flink 镜像都需要包含与 Flink 版本匹配的 Prometheus Reporter 插件。Flink 运行时的高级配置中加入：

```json
{
  "metrics.reporter.prom.factory.class": "org.apache.flink.metrics.prometheus.PrometheusReporterFactory",
  "metrics.reporter.prom.port": "9249",
  "metrics.reporter.prom.filterLabelValueCharacters": "false"
}
```

将这三项加入 Flink 运行时的高级配置。关闭 `filterLabelValueCharacters` 后，Reporter 会保留 `job_name` 中的短横线，监控筛选值即可与 Flink 作业名一致。该配置作用于 Reporter 导出的所有指标标签值，需要重启 Flink 运行时后生效；Kubernetes Application 集群需要重新部署，Session 集群重启会影响该 Session 上的运行作业，请安排维护窗口。

### 2. 在 Pod Template 声明指标端口

在 JobManager 和 TaskManager 使用的 Pod Template 中，给 `flink-main-container` 添加以下端口。将片段合并到现有模板，保留已有环境变量、卷和挂载；如果共用同一份模板，只需添加一次。

```yaml
spec:
  containers:
    - name: flink-main-container
      ports:
        - name: prometheus
          containerPort: 9249
          protocol: TCP
```

端口声明本身不会启动 Reporter，必须同时完成上一步配置。

## 应用 PodMonitor

在本目录执行：

```bash
kubectl --kubeconfig /Users/junyao/.kube/data-center-config \
  apply -f flink-podmonitor.yaml
```

也可以先切换到目标集群对应的 kubeconfig，再运行：

```bash
kubectl apply -f flink-podmonitor.yaml
```

Pod Template 更新后，已存在且未声明 `prometheus` 端口的 Pod 不会自动开始被抓取；需要重启对应 Session，或重新部署 Application 作业，使新模板生效。

## 验证

1. 在 Flink JM/TM 容器内访问 `http://localhost:9249/metrics`，确认返回 Prometheus 指标。
2. 在 Prometheus 的 **Status → Targets** 中检查 `flink-metrics` 抓取目标是否为 `UP`，并查看错误详情。
3. 在 Grafana Explore 选择 Prometheus 数据源，查询：

   ```promql
   up{job="monitoring/flink-metrics",namespace=~"flink|flink-dev"}
   ```

   确认结果包含 `namespace`、`app` 和 `component` 标签。

## 监控范围

此 PodMonitor 采集 Flink JobManager 和 TaskManager 的指标，供 `flink-job-monitoring.json` Dashboard 使用。**当前配置不采集 RayFlow 的 SQL Gateway**：Gateway 使用独立标签和容器端口，需要额外配置指标端口与匹配的 PodMonitor，才能纳入 Prometheus 抓取。

## Flink 作业 Grafana Dashboard

`flink-job-monitoring.json` 是按本集群 Flink 2.2 Prometheus Reporter 指标制作的作业监控面板，共 56 个面板。提供“命名空间”“Flink 部署”“任务”和“算子”筛选；同一部署下的 JobManager 和 TaskManager 指标分别展示，任务和算子筛选只影响明细图。任务 I/O 表展示累计收发 Records/Bytes，以及按当前子任务数估算的并行度。

当前 Reporter 指标不提供精确任务状态和开始/结束时间。部署筛选只列出 Prometheus 当前抓取成功（`up=1`）的 JobManager。Paimon 面板仅适用于对应 connector；没有有效 Watermark 时，状态卡片显示 `0`。该 Dashboard 当前不包含 SQL Gateway 指标面板。

Dashboard 由使用者手动导入 Grafana，不通过 Kubernetes sidecar 自动 provision：

1. 进入 Grafana → **Dashboards** → **New** → **Import**。
2. 上传本目录中的 `flink-job-monitoring.json`。
3. 选择 Prometheus 数据源并确认导入。当前文件配置的数据源 UID 为 `prometheus`。
4. 打开 **Flink 作业监控（按命名空间）**，先选命名空间和部署，再按需筛选任务与算子。

默认时间范围为最近 1 小时。Dashboard 只负责展示指标，不会修改 Flink 作业或 Prometheus 抓取配置。

## 在 RayFlow 内查看监控

完成 Reporter 与 PodMonitor 部署后，可在 RayFlow **配置中心 → 插件**中添加“Flink 作业监控”，打开“配置”，填写 RayFlow 后端可访问的 Prometheus HTTP(S) 地址，并添加一个或多个要监控的 Kubernetes 命名空间后测试保存。无需填写 Grafana 地址；内置面板直接查询 Prometheus，展示 JM/TM CPU、堆内存与 TaskManager GC 时间、记录吞吐、Checkpoint 耗时、反压、失败 Checkpoint 和重启次数，默认时间范围为最近 6 小时。

该面板只查询插件配置中启用的命名空间。弹窗按命名空间和 Prometheus Flink 指标的 `job_name` 标签筛选。按上文设置 `metrics.reporter.prom.filterLabelValueCharacters=false` 后，Reporter 会保留作业名中的短横线；若仍使用默认过滤设置，`dim-bpm-companies` 可能显示为 `dim_bpm_companies`。该标签来自 Flink Reporter，与 Pod 名称无关。编辑器工具栏会优先按原名预选，并兼容过滤后的标签值。CPU 与内存图表按当前命名空间汇总；作业筛选作用于作业级指标。若面板无数据，请先在 Prometheus 确认目标为 `UP`，并检查采集结果是否包含 `namespace` 和 `job_name` 标签。数据源认证支持无认证、Basic Auth 和 Bearer Token。
