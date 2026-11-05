'use client';

export function FlinkMetricsGuide() {
  return (
    <article className="mx-auto w-full max-w-5xl p-1 md:p-2">
      <div className="space-y-8 text-sm leading-6 text-muted-foreground">
        <p>为 Flink JobManager 和 TaskManager 暴露运行指标，并让 Prometheus 抓取后在 Grafana 查询。Session 和 Application 都适用。</p>

        <section className="space-y-2">
          <h3 className="font-semibold text-base text-foreground">1. 确认镜像包含 Prometheus reporter</h3>
          <p>JM 和 TM 使用的 Flink 镜像都需要与 Flink 版本匹配的 reporter 插件。可在镜像中检查：</p>
          <Code>{`find /opt/flink/plugins -type f -name 'flink-metrics-prometheus-*.jar'`}</Code>
          <p>Flink 2.2.1 镜像中应找到类似 <code className="rounded bg-slate-100 px-1">/opt/flink/plugins/metrics-prometheus/flink-metrics-prometheus-2.2.1.jar</code> 的文件。自定义镜像缺少时，先在镜像中安装插件并重新发布。</p>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold text-base text-foreground">2. 在 Flink 配置中启用 reporter</h3>
          <p>编辑 Kubernetes Flink 运行时，在“高级 Flink 配置”的 JSON 模式中加入以下两项，端口需与 Pod 模板和抓取配置一致：</p>
          <Code>{`{
  "metrics.reporter.prom.factory.class": "org.apache.flink.metrics.prometheus.PrometheusReporterFactory",
  "metrics.reporter.prom.port": "9249"
}`}</Code>
          <p>Kubernetes Session 使用运行时配置，重启 Session 后生效；该 Session 中的作业共享 reporter。Application 可使用运行时默认配置，也可在作业配置中覆盖；需要重新部署作业。</p>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold text-base text-foreground">3. 在 Pod 模板声明指标端口</h3>
          <p>在 Flink 运行时的 Kubernetes Pod 模板中，将端口合并到 <code className="rounded bg-slate-100 px-1">flink-main-container</code>，保留已有的其他配置：</p>
          <Code>{`spec:
  containers:
    - name: flink-main-container
      ports:
        - name: prometheus
          containerPort: 9249
          protocol: TCP`}</Code>
          <p>重启 Session 或重新部署 Application，确认新建的 JM 和 TM Pod 都声明了名为 <code className="rounded bg-slate-100 px-1">prometheus</code> 的端口。</p>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold text-base text-foreground">4. 配置 Prometheus 抓取</h3>
          <p>若集群使用 Prometheus Operator，可创建 PodMonitor。下面示例的监控命名空间为 <code className="rounded bg-slate-100 px-1">monitoring</code>，Flink 命名空间为 <code className="rounded bg-slate-100 px-1">flink</code> 和 <code className="rounded bg-slate-100 px-1">flink-dev</code>；请按环境调整：</p>
          <Code>{`apiVersion: monitoring.coreos.com/v1
kind: PodMonitor
metadata:
  name: flink-jobs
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
  podMetricsEndpoints:
    - port: prometheus
      path: /metrics
      interval: 30s`}</Code>
          <p>应用资源：<code className="rounded bg-slate-100 px-1">kubectl apply -f flink-podmonitor.yaml</code>。Prometheus 必须选择 PodMonitor 上的标签；示例中的 <code className="rounded bg-slate-100 px-1">release: prometheus-stack</code> 要与集群实际配置一致。若没有 Prometheus Operator CRD，需使用当前 Prometheus 支持的 Kubernetes Pod 服务发现配置。</p>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold text-base text-foreground">5. 验证抓取并在 Grafana 查询</h3>
          <ol className="list-decimal space-y-1 pl-5">
            <li>检查 Flink JM/TM 容器内的 <code className="rounded bg-slate-100 px-1">http://localhost:9249/metrics</code> 是否返回指标文本。</li>
            <li>在 Prometheus 的 Status → Targets 中确认 Flink 抓取目标为 <code className="rounded bg-slate-100 px-1">UP</code>。</li>
            <li>在 Grafana Explore 选择 Prometheus 数据源，可先查询 <code className="rounded bg-slate-100 px-1">up&#123;namespace="flink"&#125;</code>，再搜索 <code className="rounded bg-slate-100 px-1">flink_</code> 指标。</li>
          </ol>
        </section>

        <section className="space-y-2">
          <h3 className="font-semibold text-base text-foreground">常见问题</h3>
          <ul className="list-disc space-y-1 pl-5">
            <li>端口无响应：检查 reporter 配置是否生效、镜像插件版本是否匹配，以及 JM/TM 日志中的初始化错误。</li>
            <li>Prometheus 找不到目标：检查 PodMonitor 标签、命名空间、Pod 标签和端口名是否一致。</li>
            <li>Target 为 DOWN：查看 Target 错误详情，并检查网络策略、CNI 或防火墙是否允许 Prometheus 访问 Flink Pod 的 9249 端口。</li>
          </ul>
          <p>本指南覆盖 Flink JM/TM 作业指标。Flink Kubernetes Operator 自身的控制面指标需要单独配置。</p>
        </section>
      </div>
    </article>
  );
}

function Code({ children }: { children: string }) {
  return <pre className="overflow-x-auto rounded-md bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100">{children}</pre>;
}
