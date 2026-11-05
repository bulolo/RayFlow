'use client';

import { Activity, AlertTriangle, ArrowDownToLine, ArrowUpRight, BookOpen, CheckCircle2, Gauge, Layers3, Network, Server } from 'lucide-react';
import type { ReactNode } from 'react';

const inlineCode = 'rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-800';

export function FlinkMetricsGuide() {
  return (
    <article className="mx-auto w-full max-w-6xl space-y-5 p-1 md:p-2">
      <header className="overflow-hidden rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-950 via-slate-900 to-blue-950 text-white shadow-sm">
        <div className="p-6 md:p-8">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[11px] font-semibold tracking-wide text-blue-100">
              <Activity className="h-3.5 w-3.5" /> FLINK OBSERVABILITY
            </span>
            <span className="rounded-full border border-white/15 px-3 py-1 text-[11px] font-medium text-slate-300">Flink 2.2 · Kubernetes</span>
          </div>
          <p className="max-w-3xl text-sm leading-6 text-slate-200 md:text-base">
            配置 JobManager 与 TaskManager 指标采集，在 Prometheus 中验证抓取，再用 Grafana 查看运行状态。适用于 Kubernetes Session 与 Application。
          </p>
        </div>
        <div className="grid grid-cols-2 border-t border-white/10 bg-white/[0.04] md:grid-cols-4">
          <FlowItem href="#flink-guide-step-02" icon={<Server className="h-4 w-4" />} title="Flink Reporter" detail="暴露 /metrics" />
          <FlowItem href="#flink-guide-step-03" icon={<Network className="h-4 w-4" />} title="Pod 端口" detail="命名 prometheus" />
          <FlowItem href="#flink-guide-step-04" icon={<Layers3 className="h-4 w-4" />} title="PodMonitor" detail="发现 Flink Pods" />
          <FlowItem href="#flink-guide-dashboard" icon={<Gauge className="h-4 w-4" />} title="Grafana" detail="查询与看板" />
        </div>
      </header>

      <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50/80 p-4 text-sm leading-6 text-blue-950">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-700" />
        <p><span className="font-semibold">部署前检查：</span>JobManager/TaskManager 镜像中有匹配 Flink 版本的 reporter 插件；Prometheus 能选择 PodMonitor；Kubernetes 网络允许 Prometheus 访问 Flink Pod 的指标端口。</p>
      </div>

      <div className="space-y-4">
        <Step id="flink-guide-step-01" number="01" title="确认镜像包含 Prometheus reporter" hint="JM 与 TM 使用的镜像都需要插件。">
          <p>在镜像或运行容器中检查插件文件：</p>
          <Code label="Shell">{`find /opt/flink/plugins -type f -name 'flink-metrics-prometheus-*.jar'`}</Code>
          <p>Flink 2.2.1 镜像应包含类似 <code className={inlineCode}>/opt/flink/plugins/metrics-prometheus/flink-metrics-prometheus-2.2.1.jar</code> 的文件。自定义镜像缺少插件时，先安装与 Flink 版本匹配的 reporter，再发布镜像。</p>
        </Step>

        <Step id="flink-guide-step-02" number="02" title="启用 Flink Prometheus reporter" hint="在 Flink 运行时的高级配置中设置。">
          <p>编辑 Kubernetes Flink 运行时，在高级 Flink 配置的 JSON 模式中加入以下配置：</p>
          <Code label="JSON · flinkConfig">{`{
  "metrics.reporter.prom.factory.class": "org.apache.flink.metrics.prometheus.PrometheusReporterFactory",
  "metrics.reporter.prom.port": "9249"
}`}</Code>
          <div className="grid gap-3 md:grid-cols-2">
            <InfoCard title="Session" text="修改运行时配置后，停止并重新启动 Session；该 Session 的作业共享 reporter。" />
            <InfoCard title="Application" text="运行时配置作为默认值，作业配置可以覆盖；修改后重新部署作业。" />
          </div>
          <p className="text-xs text-slate-500">Flink 2.2 reporter 默认端口为 9249；显式设置便于与 Pod 端口和 PodMonitor 对齐。</p>
        </Step>

        <Step id="flink-guide-step-03" number="03" title="声明指标端口" hint="JobManager 和 TaskManager 的 Pod Template 都要包含 prometheus 端口。">
          <p>模板入口：<span className="font-semibold">资源中心 → Flink 运行时 → 新建或编辑 Kubernetes 运行时 → Kubernetes 连接与 Pod 模板 → Pod Template</span>。</p>
          <p>在 JobManager 和 TaskManager 使用的 Pod Template 中，将端口添加到 <code className={inlineCode}>flink-main-container</code>。若共用一个默认模板，只需在该容器下添加一次。保留模板已有的 S3 环境变量、卷和挂载，不要用示例覆盖整份模板。</p>
          <Code label="Pod Template 片段">{`spec:
  containers:
    - name: flink-main-container
      ports:
        - name: prometheus
          containerPort: 9249
          protocol: TCP`}</Code>
          <p>端口声明不会启动 Reporter；Flink Prometheus Reporter 仍须在上一步配置为监听 <code className={inlineCode}>9249</code>。</p>
        </Step>

        <Step id="flink-guide-step-04" number="04" title="创建 PodMonitor" hint="示例使用 monitoring 命名空间与 kube-prometheus-stack。">
          <p>下面是 <code className={inlineCode}>flink-metrics</code> PodMonitor 示例。按需修改 Flink 命名空间；<code className={inlineCode}>release</code> 标签必须匹配 Prometheus 对象的 PodMonitor selector：</p>
          <Code label="YAML · flink-podmonitor.yaml">{`apiVersion: monitoring.coreos.com/v1
kind: PodMonitor
metadata:
  name: flink-metrics
  namespace: monitoring
  labels:
    release: prometheus-stack
spec:
  namespaceSelector:
    matchNames:
      - flink
      - flink-dev
  selector:
    matchLabels:
      type: flink-native-kubernetes
  podTargetLabels:
    - app
    - component
    - type
  podMetricsEndpoints:
    - port: prometheus
      path: /metrics
      interval: 30s
      scrapeTimeout: 10s
`}</Code>
          <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
            <span className="text-slate-600">应用 PodMonitor 配置</span>
            <code className="font-mono font-semibold text-slate-800">kubectl apply -f flink-podmonitor.yaml</code>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            <InfoCard title="选择范围" text={<>namespaceSelector 选择 Flink Pod 所在命名空间；Prometheus 的 <code className={inlineCode}>podMonitorNamespaceSelector</code> 和 <code className={inlineCode}>podMonitorSelector</code> 也必须选中此 PodMonitor。</>} />
            <InfoCard title="旧 Pod" text="没有声明 prometheus 端口的 Pod 不会成为抓取目标。更新 Pod Template 后，重启 Session 或重新部署 Application 作业。" />
          </div>
          <p className="text-xs text-slate-500"><code className={inlineCode}>podTargetLabels</code> 会将 <code className={inlineCode}>app</code>、<code className={inlineCode}>component</code> 等 Pod 标签带入指标，供 Grafana 按部署和 JM/TM 筛选。</p>
        </Step>

        <Step id="flink-guide-step-05" number="05" title="验证抓取并检查指标" hint="按顺序确认端点、Prometheus Target 与指标序列。">
          <ol className="grid gap-3 md:grid-cols-2">
            <CheckItem>在 Flink JM/TM 容器中访问 <code className={inlineCode}>http://localhost:9249/metrics</code>，确认返回 Prometheus 指标文本。</CheckItem>
            <CheckItem>在 Prometheus 的 <span className="font-semibold">Status → Targets</span> 中确认 Flink Target 状态为 <code className={inlineCode}>UP</code>。</CheckItem>
            <CheckItem>在 Grafana Explore 选择 Prometheus 数据源，查 <code className={inlineCode}>up&#123;job=&quot;monitoring/flink-metrics&quot;,namespace=~&quot;flink|flink-dev&quot;&#125;</code>；确认结果包含 <code className={inlineCode}>component</code> 与 <code className={inlineCode}>app</code> 标签。</CheckItem>
            <CheckItem>再查 <code className={inlineCode}>flink_taskmanager_job_task_operator_numRecordsOutPerSecond&#123;job=&quot;monitoring/flink-metrics&quot;,namespace=&quot;flink-dev&quot;,app=~&quot;作业名.*&quot;&#125;</code>，确认最近有样本。<code className={inlineCode}>up=1</code> 只说明抓取连通；速率为 0 也可能表示任务暂时空闲。</CheckItem>
            <CheckItem>在 Flink Web Dashboard 的作业 Metrics 页签中选中 Task，核对 Task/Operator 指标名称及是否有数据。</CheckItem>
          </ol>
          <p className="text-xs text-slate-500">本示例抓取间隔为 30 秒；Grafana 曲线会按抓取间隔更新。检查短暂中断时，先确认时间范围覆盖最近样本，并检查命名空间与 Flink 部署筛选。</p>
        </Step>
      </div>

      <section id="flink-guide-dashboard" className="scroll-mt-4 grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center gap-2">
            <Gauge className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-bold text-slate-900">Grafana Dashboard 建议</h3>
          </div>
          <p className="text-sm leading-6 text-slate-600">Apache Flink 官方提供指标定义与 reporter 配置，没有发布官方 Grafana Dashboard。可先下载平台适配版；社区模板仅供参考，导入后需要核对指标名、标签和作业变量。</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <a className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-white transition hover:bg-primary/90" href="/downloads/flink-job-monitoring.json" download="flink-job-monitoring.json">
              下载平台适配版 Dashboard <ArrowDownToLine className="h-3.5 w-3.5" />
            </a>
            <a className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-primary/30 hover:bg-primary/5 hover:text-primary" href="https://grafana.com/grafana/dashboards/14911-flink/" target="_blank" rel="noreferrer">
              Apache Flink (2021) · ID 14911 <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-500">下载文件包含命名空间、Flink 部署、JobManager / TaskManager 及常用任务指标面板。ID 14911 标注适配 Flink 1.12 / 1.13，未由 Apache Flink 官方维护；用于 Flink 2.2 时需检查并调整查询。</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h3 className="mb-3 text-sm font-bold text-slate-900">建议关注的面板</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            <MetricChip title="吞吐" metrics="numRecordsInPerSecond · numRecordsOutPerSecond" />
            <MetricChip title="Checkpoint" metrics="lastCheckpointDuration · numberOfFailedCheckpoints" />
            <MetricChip title="任务状态" metrics="busyTimeMsPerSecond · idleTimeMsPerSecond" />
            <MetricChip title="反压" metrics="backPressuredTimeMsPerSecond" />
          </div>
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
            Reporter 会将 Flink Counter 导出为 Gauge、Meter 导出为表示速率的 Gauge、Histogram 导出为 Summary。不要直接对累计 Counter 套用 <code className="rounded bg-white/70 px-1 font-mono">rate()</code>；先在 Explore 确认实际指标类型、名称与标签。失败 Checkpoint 指标为尽力更新，可能不完全准确。
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-rose-200 bg-rose-50/70 p-5">
        <div className="mb-3 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-rose-700" />
          <h3 className="text-sm font-bold text-rose-950">常见问题</h3>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Trouble title="端口无响应" text="检查 reporter 配置、镜像插件版本和 JM/TM 初始化日志。" />
          <Trouble title="Prometheus 没有目标" text="核对 Prometheus 的 PodMonitor 选择器、资源命名空间、namespaceSelector 和 Pod 标签。" />
          <Trouble title="Target 为 DOWN" text="查看 Target 错误详情，并检查 CNI、防火墙或网络策略是否放行 9249。" />
          <Trouble title="Target 为 UP，但指标为空" text="确认 JM/TM 都启用了 reporter，并检查指标名与 app、component 标签筛选。" />
        </div>
        <p className="mt-3 text-xs leading-5 text-rose-900/75">本指南覆盖 Flink JM/TM 作业指标。Flink Kubernetes Operator 控制面指标需要单独配置。</p>
      </section>

      <section className="rounded-xl border border-slate-200 bg-slate-50 p-5">
        <div className="mb-3 flex items-center gap-2">
          <BookOpen className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-bold text-slate-900">Apache Flink 官方参考</h3>
        </div>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          <ReferenceCard href="https://nightlies.apache.org/flink/flink-docs-release-2.2/docs/deployment/metric_reporters/" title="Metric Reporters" description="Reporter 插件加载、Prometheus 配置与端口。" />
          <ReferenceCard href="https://nightlies.apache.org/flink/flink-docs-release-2.2/docs/ops/metrics/" title="Metrics" description="Flink 系统指标、作用域与名称定义。" />
          <ReferenceCard href="https://nightlies.apache.org/flink/flink-docs-release-2.2/docs/deployment/resource-providers/native_kubernetes/" title="Kubernetes Pod Template" description="模板编辑入口、flink-main-container 与字段合并规则。" />
        </div>
      </section>
    </article>
  );
}

function FlowItem({ href, icon, title, detail }: { href: string; icon: ReactNode; title: string; detail: string }) {
  return <a href={href} className="group flex items-center gap-2.5 border-r border-white/10 px-4 py-3 last:border-r-0 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-300 md:px-5">
    <span className="text-blue-200">{icon}</span>
    <span className="min-w-0"><span className="block text-xs font-semibold text-white group-hover:text-blue-100">{title}</span><span className="block text-[10px] text-slate-400">{detail}</span></span>
  </a>;
}

function Step({ id, number, title, hint, children }: { id: string; number: string; title: string; hint: string; children: ReactNode }) {
  return <section id={id} className="scroll-mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:p-5">
    <div className="mb-4 flex items-start gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 font-mono text-xs font-bold text-blue-700 ring-1 ring-inset ring-blue-100">{number}</span>
      <div className="min-w-0 pt-0.5"><h3 className="text-sm font-bold text-slate-900 md:text-base">{title}</h3><p className="mt-0.5 text-xs leading-5 text-slate-500">{hint}</p></div>
    </div>
    <div className="space-y-3 pl-0 text-sm leading-6 text-slate-600 md:pl-12">{children}</div>
  </section>;
}

function Code({ children, label }: { children: string; label: string }) {
  return <div className="overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
    <div className="flex items-center justify-between border-b border-white/10 px-3 py-2"><span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</span><span className="flex gap-1"><i className="h-2 w-2 rounded-full bg-rose-400/80" /><i className="h-2 w-2 rounded-full bg-amber-300/80" /><i className="h-2 w-2 rounded-full bg-emerald-400/80" /></span></div>
    <pre className="overflow-x-auto p-4 font-mono text-[11px] leading-5 text-slate-100">{children}</pre>
  </div>;
}

function InfoCard({ title, text }: { title: string; text: ReactNode }) {
  return <div className="rounded-lg border border-slate-200 bg-slate-50 p-3"><h4 className="text-xs font-bold text-slate-800">{title}</h4><p className="mt-1 text-xs leading-5 text-slate-600">{text}</p></div>;
}

function CheckItem({ children }: { children: ReactNode }) {
  return <li className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-700"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" /><span>{children}</span></li>;
}

function MetricChip({ title, metrics }: { title: string; metrics: string }) {
  return <div className="rounded-lg border border-slate-200 bg-slate-50 p-3"><h4 className="text-[11px] font-bold text-slate-800">{title}</h4><p className="mt-1 break-words font-mono text-[10px] leading-4 text-slate-500">{metrics}</p></div>;
}

function Trouble({ title, text }: { title: string; text: string }) {
  return <div className="rounded-lg border border-rose-200/80 bg-white/70 p-3"><h4 className="text-xs font-bold text-rose-950">{title}</h4><p className="mt-1 text-xs leading-5 text-rose-900/75">{text}</p></div>;
}

function ReferenceCard({ href, title, description }: { href: string; title: string; description: string }) {
  return <a href={href} target="_blank" rel="noreferrer" className="group flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3 transition hover:border-blue-300 hover:shadow-sm">
    <span><span className="block text-xs font-bold text-slate-800 group-hover:text-primary">Flink 2.2 {title}</span><span className="mt-1 block text-xs text-slate-500">{description}</span></span>
    <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400 transition group-hover:text-primary" />
  </a>;
}
