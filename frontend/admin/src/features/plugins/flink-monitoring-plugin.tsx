'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Activity, ArrowDown, ArrowUp, Cpu, Database, Gauge, Info, Loader2, Maximize2, MemoryStick, Plus, RefreshCw, RotateCcw, Settings2, Timer, TriangleAlert, Waves, X, type LucideIcon } from 'lucide-react';
import { Button, Field, Modal, Select, Tooltip } from '@/components/ui';
import {
  getFlinkMonitoringConfig,
  listFlinkMonitoringLabels,
  queryFlinkMonitoringMetric,
  saveFlinkMonitoringConfig,
  testFlinkMonitoringConfig,
} from '@/shared/api';
import { toast } from '@/lib/toast';
import { getErrorMessage } from '@/lib/error-message';
import { useTenantStore } from '@/stores/tenant-store';

type ConfigForm = { prometheusUrl: string; namespaces: string[]; authType: 'NONE' | 'BASIC' | 'BEARER'; username: string; secret: string };
type MatrixSeries = { metric?: Record<string, string>; values?: [number, string][] }[];
type MetricKey = 'tmProcessCpuLimitCores' | 'tmProcessCpuUsedCores' | 'tmProcessCpuQuotaUsagePercent' | 'jmProcessCpuLimitCores' | 'jmProcessCpuUsedCores' | 'jmProcessCpuQuotaUsagePercent' | 'tmProcessMemoryLimitGiB' | 'tmProcessMemoryUsedGiB' | 'jmProcessMemoryLimitGiB' | 'jmProcessMemoryUsedGiB' | 'taskSlotsTotal' | 'tmHeapUsedGiB' | 'tmHeapMaxGiB' | 'jmHeapUsedGiB' | 'jmHeapMaxGiB' | 'recordsIn' | 'recordsOut' | 'taskBusyPercent' | 'taskIdlePercent' | 'backpressure' | 'checkpointDuration' | 'checkpointAge' | 'failedCheckpoints' | 'restarts';
type MetricData = Partial<Record<MetricKey, MatrixSeries>>;
type ChartSeries = { name: string; values: [number, string][]; color: string };
type ChartWindow = { hours: number; rangeEnd: number; loading: boolean };
type MetricChartProps = ChartWindow & { title: string; unit: string; series: ChartSeries[] };

const EMPTY_FORM: ConfigForm = { prometheusUrl: '', namespaces: [], authType: 'NONE', username: '', secret: '' };
const TIME_RANGES = [
  { value: '1', label: '最近 1 小时' },
  { value: '6', label: '最近 6 小时' },
  { value: '24', label: '最近 24 小时' },
  { value: '72', label: '最近 3 天' },
];
const METRICS: { key: MetricKey; label: string; unit: string; color: string; icon: LucideIcon }[] = [
  { key: 'tmProcessCpuLimitCores', label: 'TaskManager CPU 配额', unit: '核', color: '#1d4ed8', icon: Cpu },
  { key: 'tmProcessCpuUsedCores', label: 'TaskManager CPU 用量', unit: '核', color: '#0f766e', icon: Cpu },
  { key: 'tmProcessCpuQuotaUsagePercent', label: 'TaskManager CPU 配额使用率', unit: '%', color: '#0891b2', icon: Cpu },
  { key: 'jmProcessCpuLimitCores', label: 'JobManager CPU 配额', unit: '核', color: '#4f46e5', icon: Cpu },
  { key: 'jmProcessCpuUsedCores', label: 'JobManager CPU 用量', unit: '核', color: '#a21caf', icon: Cpu },
  { key: 'jmProcessCpuQuotaUsagePercent', label: 'JobManager CPU 配额使用率', unit: '%', color: '#7c3aed', icon: Cpu },
  { key: 'tmProcessMemoryLimitGiB', label: 'TaskManager 进程内存上限', unit: 'GiB', color: '#1d4ed8', icon: MemoryStick },
  { key: 'tmProcessMemoryUsedGiB', label: 'TaskManager 内存占用', unit: 'GiB', color: '#0f766e', icon: MemoryStick },
  { key: 'jmProcessMemoryLimitGiB', label: 'JobManager 进程内存上限', unit: 'GiB', color: '#4f46e5', icon: MemoryStick },
  { key: 'jmProcessMemoryUsedGiB', label: 'JobManager 内存占用', unit: 'GiB', color: '#a21caf', icon: MemoryStick },
  { key: 'taskSlotsTotal', label: 'TaskManager Slots 总数', unit: '个', color: '#64748b', icon: Cpu },
  { key: 'tmHeapUsedGiB', label: 'TM JVM 堆已用', unit: 'GiB', color: '#2563eb', icon: MemoryStick },
  { key: 'tmHeapMaxGiB', label: 'TM JVM 堆上限', unit: 'GiB', color: '#94a3b8', icon: MemoryStick },
  { key: 'jmHeapUsedGiB', label: 'JM JVM 堆已用', unit: 'GiB', color: '#db2777', icon: Database },
  { key: 'jmHeapMaxGiB', label: 'JM JVM 堆上限', unit: 'GiB', color: '#94a3b8', icon: Database },
  { key: 'recordsIn', label: '输入记录速率', unit: '条/秒', color: '#2563eb', icon: ArrowDown },
  { key: 'recordsOut', label: '输出记录速率', unit: '条/秒', color: '#16a34a', icon: ArrowUp },
  { key: 'taskBusyPercent', label: '任务忙碌时间', unit: '%', color: '#0891b2', icon: Activity },
  { key: 'taskIdlePercent', label: '任务空闲时间', unit: '%', color: '#94a3b8', icon: Timer },
  { key: 'backpressure', label: '反压时间占比', unit: '%', color: '#e11d48', icon: Waves },
  { key: 'checkpointDuration', label: 'Checkpoint 耗时', unit: '秒', color: '#7c3aed', icon: Timer },
  { key: 'checkpointAge', label: '距上次成功 Checkpoint', unit: '分钟', color: '#d97706', icon: Timer },
  { key: 'failedCheckpoints', label: '失败 Checkpoint', unit: '次', color: '#dc2626', icon: TriangleAlert },
  { key: 'restarts', label: '作业重启次数', unit: '次', color: '#ea580c', icon: RotateCcw },
];
const STABILITY_METRICS = METRICS.filter((metric) => ['checkpointAge', 'failedCheckpoints', 'restarts'].includes(metric.key));
const METRIC_HELP: Partial<Record<MetricKey, string>> = {
  tmProcessCpuLimitCores: 'TM 容器 CPU 配额。',
  tmProcessCpuUsedCores: 'TM 最近 5 分钟的 CPU 使用量。',
  tmProcessCpuQuotaUsagePercent: 'TM CPU 使用量占其配额的比例。',
  jmProcessCpuLimitCores: 'JM 容器 CPU 配额。',
  jmProcessCpuUsedCores: 'JM 最近 5 分钟的 CPU 使用量。',
  jmProcessCpuQuotaUsagePercent: 'JM CPU 使用量占其配额的比例。',
  tmProcessMemoryLimitGiB: 'Kubernetes 容器的实际内存限制；应与 taskmanager.memory.process.size 相符。',
  tmProcessMemoryUsedGiB: 'TaskManager 容器内存使用量，与 kubectl top 口径接近。',
  jmProcessMemoryLimitGiB: 'Kubernetes 容器的实际内存限制；应与 jobmanager.memory.process.size 相符。',
  jmProcessMemoryUsedGiB: 'JobManager 容器内存使用量，与 kubectl top 口径接近。',
  taskSlotsTotal: '此部署中 TaskManager 的 Slots 总数。',
  recordsIn: 'TaskManager 每秒读入的记录数。',
  recordsOut: 'TaskManager 每秒输出的记录数。',
  taskBusyPercent: '任务忙碌时间占比。',
  taskIdlePercent: '任务空闲时间占比。',
  backpressure: '任务反压时间占比。',
  checkpointDuration: '最近一次 Checkpoint 耗时。',
  checkpointAge: '距上次成功 Checkpoint 的时间。',
  failedCheckpoints: '失败 Checkpoint 次数。',
  restarts: '作业重启次数。',
};
const CHART_HELP: Record<string, string> = {
  'CPU 配额使用率': '分别显示 TaskManager 和 JobManager 的 CPU 使用率。',
  'TaskManager JVM 堆内存': '当前部署内所有 TaskManager JVM 堆已用量与上限的各自总和。',
  'JobManager JVM 堆内存': 'JobManager JVM 堆的已用量和上限。',
  '输入 / 输出记录速率': '每秒读入与输出记录数。',
  'Checkpoint 耗时': '最近 Checkpoint 耗时。',
  '任务时间分布': '忙碌、空闲与反压时间占比。',
};
type MonitorSelection = { namespace?: string; deploymentName?: string; jobName?: string; hours?: string; sessionJob?: boolean; flinkJobId?: string; unavailableReason?: string };

function resolveMonitoringHours(requested: string | undefined, storageKey: string) {
  if (requested && TIME_RANGES.some(({ value }) => value === requested)) return requested;
  try {
    const saved = window.localStorage.getItem(storageKey);
    return TIME_RANGES.find(({ value }) => value === saved)?.value ?? '1';
  } catch {
    return '1';
  }
}

function syncMonitoringUrl(namespace: string, deployment: string, hours: string) {
  if (typeof window === 'undefined' || window.location.pathname !== '/config-center') return;
  const url = new URL(window.location.href);
  url.searchParams.set('tab', 'plugins');
  if (namespace) url.searchParams.set('monitorNamespace', namespace);
  else url.searchParams.delete('monitorNamespace');
  if (deployment) url.searchParams.set('monitorDeployment', deployment);
  else url.searchParams.delete('monitorDeployment');
  url.searchParams.set('monitorHours', hours);
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

export function FlinkMonitoringPluginActions({ canManage, afterView, initialSelection, autoOpen = false, syncUrl = false }: { canManage: boolean; afterView?: ReactNode; initialSelection?: MonitorSelection; autoOpen?: boolean; syncUrl?: boolean }) {
  const [configOpen, setConfigOpen] = useState(false);
  const [dashboardOpen, setDashboardOpen] = useState(false);
  useEffect(() => {
    if (!autoOpen || !initialSelection?.namespace) return;
    const frame = requestAnimationFrame(() => setDashboardOpen(true));
    return () => cancelAnimationFrame(frame);
  }, [autoOpen, initialSelection?.deploymentName, initialSelection?.jobName, initialSelection?.namespace]);
  return <>
    <Button size="sm" onClick={() => setDashboardOpen(true)}><Gauge className="h-4 w-4" />查看监控</Button>
    {canManage ? <Button size="sm" variant="secondary" onClick={() => setConfigOpen(true)}><Settings2 className="h-4 w-4" />配置</Button> : null}
    {afterView}
    {canManage ? <ConfigModal open={configOpen} onOpenChange={setConfigOpen} /> : null}
    <DashboardModal open={dashboardOpen} onOpenChange={setDashboardOpen} initialSelection={initialSelection} syncUrl={syncUrl} />
  </>;
}

export function FlinkMonitoringDashboardDialog({ open, onOpenChange, initialSelection }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSelection?: MonitorSelection;
}) {
  return <DashboardModal open={open} onOpenChange={onOpenChange} initialSelection={initialSelection} />;
}

function ConfigModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [form, setForm] = useState<ConfigForm>(EMPTY_FORM);
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [namespaceInput, setNamespaceInput] = useState('');
  useEffect(() => {
    if (!open) return;
    // Reset the loading indicator before each explicit config-modal open.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    void getFlinkMonitoringConfig().then((config) => {
      setConfigured(Boolean(config.configured));
      setForm({ prometheusUrl: config.prometheusUrl ?? '', namespaces: config.namespaces ?? [], authType: (config.authType ?? 'NONE') as ConfigForm['authType'], username: config.username ?? '', secret: '' });
    }).catch((error) => toast.error(getErrorMessage(error, '读取数据源配置失败'))).finally(() => setLoading(false));
  }, [open]);
  const save = async (testFirst: boolean) => {
    setSaving(true);
    try {
      if (testFirst) await testFlinkMonitoringConfig(form);
      const saved = await saveFlinkMonitoringConfig(form);
      setConfigured(Boolean(saved.configured));
      setForm((current) => ({ ...current, secret: '' }));
      toast.success(testFirst ? '连接成功，数据源已保存' : 'Prometheus 数据源已保存');
      if (testFirst) onOpenChange(false);
    } catch (error) { toast.error(getErrorMessage(error, '保存数据源失败')); }
    finally { setSaving(false); }
  };
  const addNamespace = () => {
    const value = namespaceInput.trim();
    if (value && !form.namespaces.includes(value)) setForm((current) => ({ ...current, namespaces: [...current.namespaces, value] }));
    setNamespaceInput('');
  };
  return <Modal open={open} onOpenChange={onOpenChange} title="Prometheus 数据源" description="RayFlow 服务端通过此地址读取监控数据，密钥会加密保存。" showFooter={false} size="lg">
    {loading ? <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div> : <div className="space-y-5">
      <div className="rounded-xl border border-blue-100 bg-blue-50/70 p-4 text-sm leading-6 text-blue-950">地址必须能从 RayFlow 后端访问。Docker 开发环境请用 <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs">http://host.docker.internal:端口</code>；Kubernetes 环境请用 Prometheus Service DNS，例如 <code className="rounded bg-white px-1.5 py-0.5 font-mono text-xs">http://prometheus-operated.monitoring.svc:9090</code>。不要填 localhost 或附带路径。</div>
      <Field label="Prometheus 地址" required value={form.prometheusUrl} placeholder="http://host.docker.internal:60959" onChange={(event) => setForm({ ...form, prometheusUrl: event.target.value })} />
      <div className="space-y-2"><div><h3 className="text-sm font-semibold text-slate-700">监控命名空间</h3><p className="mt-1 text-xs leading-5 text-slate-500">添加一个或多个 Kubernetes 命名空间；面板只查询这些命名空间。</p></div><div className="flex items-end gap-2"><div className="flex-1"><Field label="添加命名空间" value={namespaceInput} placeholder="例如 flink-dev" onChange={(event) => setNamespaceInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addNamespace(); } }} /></div><Button type="button" variant="secondary" disabled={!namespaceInput.trim()} onClick={addNamespace}><Plus className="h-4 w-4" />添加</Button></div><div className="flex min-h-10 flex-wrap gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2">{form.namespaces.length ? form.namespaces.map((value) => <span key={value} className="inline-flex items-center gap-1 rounded-full border border-blue-100 bg-white px-2.5 py-1 text-xs font-medium text-blue-800">{value}<button type="button" aria-label={`移除 ${value}`} className="rounded-full p-0.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600" onClick={() => setForm((current) => ({ ...current, namespaces: current.namespaces.filter((item) => item !== value) }))}><X className="h-3 w-3" /></button></span>) : <span className="px-1 py-1 text-xs text-slate-400">尚未添加命名空间</span>}</div></div>
      <label className="block space-y-1.5 text-sm font-medium text-slate-700"><span>认证方式</span><Select value={form.authType} onValueChange={(value) => setForm({ ...form, authType: value as ConfigForm['authType'] })} options={[{ value: 'NONE', label: '无认证' }, { value: 'BASIC', label: 'Basic Auth' }, { value: 'BEARER', label: 'Bearer Token' }]} /></label>
      {form.authType === 'BASIC' ? <Field label="用户名" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} /> : null}
      {form.authType !== 'NONE' ? <Field label={form.authType === 'BASIC' ? '密码' : 'Bearer Token'} type="password" value={form.secret} placeholder={configured ? '留空以保留已保存的密钥' : ''} onChange={(event) => setForm({ ...form, secret: event.target.value })} /> : null}
      {configured ? <p className="text-xs text-emerald-700">当前已配置数据源。更新地址或认证方式后保存即可生效。</p> : null}
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4"><Button variant="secondary" onClick={() => onOpenChange(false)}>取消</Button><Button variant="secondary" disabled={saving || !form.namespaces.length} onClick={() => void save(false)}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}保存</Button><Button disabled={saving || !form.prometheusUrl.trim() || !form.namespaces.length} onClick={() => void save(true)}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Activity className="h-4 w-4" />}测试并保存</Button></div>
    </div>}
  </Modal>;
}

type DashboardProps = { onOpenChange: (open: boolean) => void; initialSelection?: MonitorSelection; syncUrl?: boolean };

function DashboardModal({ open, ...props }: DashboardProps & { open: boolean }) {
  const workspace = useTenantStore((state) => state.selectedTenantSlug) ?? 'default';
  if (!open) return null;
  if (props.initialSelection?.unavailableReason) {
    return <Modal open onOpenChange={props.onOpenChange} title="Flink 作业监控" showFooter={false}>
      <p className="text-sm text-slate-600">{props.initialSelection.unavailableReason}</p>
    </Modal>;
  }
  return <MonitoringDashboard key={workspace} {...props} rangeStorageKey={`rayflow_flink_monitoring_hours:${workspace}`} />;
}

function MonitoringDashboard({ onOpenChange, initialSelection, syncUrl = false, rangeStorageKey }: DashboardProps & { rangeStorageKey: string }) {
  const [namespace, setNamespace] = useState('');
  const [selectedApp, setSelectedApp] = useState('');
  const [hours, setHours] = useState(() => resolveMonitoringHours(initialSelection?.hours, rangeStorageKey));
  const [data, setData] = useState<MetricData>({});
  const [loading, setLoading] = useState(false);
  const [namespaces, setNamespaces] = useState<string[]>([]);
  const [apps, setApps] = useState<string[]>([]);
  const [appsReady, setAppsReady] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [ready, setReady] = useState(false);
  const [namespaceUnavailable, setNamespaceUnavailable] = useState(false);
  const [namespaceAmbiguous, setNamespaceAmbiguous] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [rangeEnd, setRangeEnd] = useState(() => Date.now() / 1000);
  const sessionJob = initialSelection?.sessionJob === true;
  const flinkJobId = sessionJob ? initialSelection?.flinkJobId : undefined;
  const queryGeneration = useRef(0);
  const load = useCallback(async () => {
    const generation = ++queryGeneration.current;
    const queryHours = Number(hours);
    const step = queryHours > 24 ? 120 : 30;
    const end = Math.floor(Date.now() / (step * 1000)) * step;
    setLoading(true);
    try {
      const results = await Promise.all(METRICS.map(({ key }) => queryFlinkMonitoringMetric({
        metric: key,
        hours: queryHours,
        namespace,
        app: selectedApp,
        flinkJobId,
        end,
      }) as unknown as Promise<MatrixSeries>));
      if (generation !== queryGeneration.current) return;
      setRangeEnd(end);
      setData(Object.fromEntries(METRICS.map(({ key }, index) => [key, results[index]])) as MetricData);
      setConfigured(true);
      setLastUpdated(Date.now());
    } catch (error) {
      if (generation !== queryGeneration.current) return;
      setData({});
      if (getErrorMessage(error, '').includes('配置 Prometheus')) setConfigured(false);
      else toast.error(getErrorMessage(error, '读取监控指标失败'));
    } finally { if (generation === queryGeneration.current) setLoading(false); }
  }, [flinkJobId, hours, namespace, selectedApp]);
  useEffect(() => {
    let cancelled = false;
    // Hide the dashboard until its configuration has been reloaded.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReady(false);
    void getFlinkMonitoringConfig().then(async (config) => {
      if (cancelled) return;
      const configuredNamespaces = config.namespaces ?? [];
      const requestedNamespace = initialSelection?.namespace;
      const monitoringConfigured = Boolean(config.configured && configuredNamespaces.length);
      let selectedNamespace = requestedNamespace ?? configuredNamespaces[0] ?? '';
      let ambiguous = false;
      if (flinkJobId && monitoringConfigured) {
        try {
          const observedNamespaces = await listFlinkMonitoringLabels({ name: 'namespace', flinkJobId });
          if (requestedNamespace && observedNamespaces.includes(requestedNamespace)) {
            selectedNamespace = requestedNamespace;
          } else if (observedNamespaces.length === 1) {
            [selectedNamespace] = observedNamespaces;
          } else if (observedNamespaces.length > 1) {
            selectedNamespace = '';
            ambiguous = true;
          } else {
            selectedNamespace = requestedNamespace ?? '';
          }
        } catch (error) {
          if (cancelled) return;
          selectedNamespace = requestedNamespace ?? '';
          toast.error(getErrorMessage(error, '定位 Flink 作业命名空间失败'));
        }
      }
      if (cancelled) return;
      setNamespaces(configuredNamespaces);
      const namespaceUnavailable = Boolean(selectedNamespace && !configuredNamespaces.includes(selectedNamespace));
      setNamespaceUnavailable(namespaceUnavailable);
      setNamespaceAmbiguous(ambiguous);
      setNamespace(namespaceUnavailable ? '' : selectedNamespace);
      setSelectedApp('');
      setConfigured(monitoringConfigured);
    }).catch((error) => {
      if (cancelled) return;
      setConfigured(false);
      toast.error(getErrorMessage(error, '读取监控配置失败'));
    }).finally(() => { if (!cancelled) setReady(true); });
    return () => { cancelled = true; };
  }, [flinkJobId, initialSelection?.deploymentName, initialSelection?.jobName, initialSelection?.namespace]);
  useEffect(() => {
    if (!ready || !configured) return;
    // Prevent stale options from being selectable while this namespace loads.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAppsReady(false);
    let cancelled = false;
    const deployments = !namespace || (sessionJob && !flinkJobId)
      ? Promise.resolve<string[]>([])
      : listFlinkMonitoringLabels({ name: 'app', namespace, flinkJobId });
    void deployments.then((values) => {
      if (cancelled) return;
      setApps(values);
      if (sessionJob) {
        const expectedDeployment = initialSelection?.deploymentName;
        setSelectedApp(values.length === 1 ? values[0] : values.find((value) => value === expectedDeployment) ?? '');
        return;
      }
      const requestedApps = [initialSelection?.deploymentName, initialSelection?.jobName, initialSelection?.jobName ? toPrometheusJobLabel(initialSelection.jobName) : ''].filter(Boolean) as string[];
      setSelectedApp(requestedApps.find((requestedApp) => values.includes(requestedApp)) ?? '');
    }).catch((error) => {
      if (cancelled) return;
      setApps([]);
      setSelectedApp('');
      toast.error(getErrorMessage(error, '读取 Flink 部署失败'));
    }).finally(() => { if (!cancelled) setAppsReady(true); });
    return () => { cancelled = true; };
  }, [configured, flinkJobId, initialSelection?.deploymentName, initialSelection?.jobName, namespace, ready, sessionJob]);
  useEffect(() => {
    if (!syncUrl || !ready || !configured || !appsReady || !namespace || window.location.pathname !== '/config-center') return;
    syncMonitoringUrl(namespace, selectedApp, hours);
  }, [appsReady, configured, hours, namespace, ready, selectedApp, syncUrl]);
  useEffect(() => {
    if (ready && configured && appsReady && selectedApp && !namespaceUnavailable) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void load();
    } else if (!selectedApp || !appsReady) {
      setData({});
      setLoading(false);
    }
    return () => { queryGeneration.current += 1; };
  }, [load, namespaceUnavailable, ready, configured, appsReady, selectedApp, refresh]);
  const changeHours = (value: string) => {
    if (value === hours) return;
    queryGeneration.current += 1;
    setData({});
    setHours(value);
    try {
      window.localStorage.setItem(rangeStorageKey, value);
    } catch {
      // The dashboard still updates when the browser blocks storage.
    }
  };
  const emptySelectionMessage = sessionJob
    ? !flinkJobId
      ? '该作业暂无可用于监控的 Flink 运行实例。'
      : namespaceAmbiguous
        ? '多个命名空间采集到了同一个 Flink Job ID，无法确定当前运行位置。'
        : apps.length > 1
          ? '监控数据源返回了多个部署，无法唯一定位该 Flink 作业。'
          : '暂无该 Flink 作业的监控采样。'
    : apps.length
      ? '请选择一个 Flink 部署查看监控指标。'
      : '当前命名空间没有运行中的 Flink 部署。';
  const chartWindow = { hours: Number(hours), rangeEnd, loading };
  return <Modal open onOpenChange={onOpenChange} title="Flink 作业监控" size="fullscreen" showFooter={false} bodyClassName="bg-slate-50 !p-3 sm:!p-5 lg:!p-6">
    <div className="mx-auto max-w-[1600px] space-y-5">
      {sessionJob && initialSelection?.jobName ? <div className="text-sm font-semibold text-slate-800">{initialSelection.jobName}</div> : null}
      {!configured && ready ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">请先在配置中心的 Flink 作业监控插件中配置 Prometheus 地址和命名空间。</div> : null}
      {namespaceUnavailable && ready ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">当前作业所在命名空间尚未加入监控配置，请先在配置中心 → 插件 → Flink 作业监控中添加该命名空间。</div> : null}
      {configured ? <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-2 xl:grid-cols-[minmax(12rem,1fr)_minmax(16rem,1.4fr)_10rem_auto] xl:items-end">
        <label className="space-y-1.5 text-xs font-semibold text-slate-500">命名空间<Select value={namespace} disabled={sessionJob} onValueChange={(value) => { queryGeneration.current += 1; setData({}); setNamespace(value); setNamespaceUnavailable(false); setSelectedApp(''); setApps([]); setAppsReady(false); if (syncUrl) syncMonitoringUrl(value, '', hours); }} options={namespaces.map((value) => ({ value, label: value }))} /></label>
        <label className="space-y-1.5 text-xs font-semibold text-slate-500">Flink 部署<Select value={selectedApp} placeholder={!appsReady ? '正在加载部署...' : sessionJob ? '未定位到 Session 部署' : '请选择一个 Flink 部署'} disabled={sessionJob || !appsReady || !apps.length} onValueChange={(value) => { queryGeneration.current += 1; setData({}); setSelectedApp(value); if (syncUrl) syncMonitoringUrl(namespace, value, hours); }} options={apps.map((value) => ({ value, label: value }))} /></label>
        <label className="space-y-1.5 text-xs font-semibold text-slate-500">时间范围<Select aria-label="时间范围" value={hours} onValueChange={changeHours} options={TIME_RANGES} /></label>
        <div className="flex items-center justify-between gap-3 sm:col-span-2 xl:col-span-1 xl:justify-end"><span className="text-[11px] tabular-nums text-slate-400">{lastUpdated ? `更新于 ${new Date(lastUpdated).toLocaleTimeString('zh-CN')}` : '等待数据'}</span><Button variant="secondary" disabled={loading || !selectedApp} onClick={() => setRefresh((value) => value + 1)}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}刷新</Button></div>
      </div> : null}
      {configured && appsReady && selectedApp ? <>
      <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:p-6">
        <div className="flex items-start gap-3 border-b border-slate-100 pb-4"><span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><Cpu className="h-4 w-4" /></span><div><h3 className="text-sm font-bold text-slate-900">资源概览</h3><p className="mt-1 text-xs leading-5 text-slate-500">{sessionJob ? 'CPU、内存和 Slot 为 Session 集群共享资源。' : '分别查看 JobManager 和 TaskManager 的 CPU、内存使用情况。'}</p></div></div>
        <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3"><div className="text-xs font-semibold text-blue-950">快速读图</div><p className="mt-1 text-xs leading-5 text-blue-900">先看 JM/TM 卡片：“已用 / 上限”，百分比 = 已用 ÷ 上限；黄条 ≥80%、红条 ≥90% 仅作提醒。再看趋势。JVM 堆是进程内存的一部分；短时升高先观察，持续接近上限并伴随作业变慢时再排查。</p></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <RoleResourceCard title="JobManager" {...chartWindow} help="CPU 和内存上限都取自 Kubernetes 容器限制；Flink 参数 jobmanager.memory.process.size 应与容器内存限制相符。" cpuUsed={data.jmProcessCpuUsedCores} cpuLimit={data.jmProcessCpuLimitCores} memoryUsed={data.jmProcessMemoryUsedGiB} memoryLimit={data.jmProcessMemoryLimitGiB} />
          <RoleResourceCard title="TaskManager" {...chartWindow} help="CPU 和内存上限都取自 Kubernetes 容器限制；Flink 参数 taskmanager.memory.process.size 应与容器内存限制相符。" cpuUsed={data.tmProcessCpuUsedCores} cpuLimit={data.tmProcessCpuLimitCores} memoryUsed={data.tmProcessMemoryUsedGiB} memoryLimit={data.tmProcessMemoryLimitGiB} slots={data.taskSlotsTotal} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="lg:col-span-2"><MetricChart title="CPU 配额使用率" unit="%" {...chartWindow} series={[{ name: 'JobManager', values: data.jmProcessCpuQuotaUsagePercent?.[0]?.values ?? [], color: '#7c3aed' }, { name: 'TaskManager', values: data.tmProcessCpuQuotaUsagePercent?.[0]?.values ?? [], color: '#0891b2' }]} /></div>
          <MetricChart title="JobManager JVM 堆内存" unit="GiB" {...chartWindow} series={[{ name: '已用', values: data.jmHeapUsedGiB?.[0]?.values ?? [], color: '#db2777' }, { name: '上限', values: data.jmHeapMaxGiB?.[0]?.values ?? [], color: '#94a3b8' }]} />
          <MetricChart title="TaskManager JVM 堆内存" unit="GiB" {...chartWindow} series={[{ name: '已用', values: data.tmHeapUsedGiB?.[0]?.values ?? [], color: '#2563eb' }, { name: '上限', values: data.tmHeapMaxGiB?.[0]?.values ?? [], color: '#94a3b8' }]} />
        </div>
      </section>
      <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:p-6">
        <div className="flex items-start gap-3 border-b border-slate-100 pb-4"><span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-700"><Activity className="h-4 w-4" /></span><div><h3 className="text-sm font-bold text-slate-900">作业运行</h3><p className="mt-1 text-xs leading-5 text-slate-500">数据吞吐、Checkpoint、任务时间分布与稳定性。</p></div></div>
        <div className="grid gap-4 lg:grid-cols-2">
          <MetricChart title="输入 / 输出记录速率" unit="条/秒" {...chartWindow} series={[{ name: '输入', values: data.recordsIn?.[0]?.values ?? [], color: '#2563eb' }, { name: '输出', values: data.recordsOut?.[0]?.values ?? [], color: '#16a34a' }]} />
          <MetricChart title="Checkpoint 耗时" unit="秒" {...chartWindow} series={[{ name: '耗时', values: data.checkpointDuration?.[0]?.values ?? [], color: '#7c3aed' }]} />
          <div className="lg:col-span-2"><MetricChart title="任务时间分布" unit="%" {...chartWindow} series={[{ name: '忙碌', values: data.taskBusyPercent?.[0]?.values ?? [], color: '#0891b2' }, { name: '空闲', values: data.taskIdlePercent?.[0]?.values ?? [], color: '#94a3b8' }, { name: '反压', values: data.backpressure?.[0]?.values ?? [], color: '#e11d48' }]} /></div>
          <div className="lg:col-span-2"><div className="mb-3 text-xs font-semibold text-slate-500">Checkpoint 与稳定性</div><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{STABILITY_METRICS.map((metric) => <MetricCard key={metric.key} metric={metric} series={data[metric.key]} {...chartWindow} />)}</div></div>
        </div>
      </section>
      </> : configured && appsReady && !selectedApp && !namespaceUnavailable ? <div className="rounded-xl border border-slate-200 bg-white px-5 py-8 text-center text-sm text-slate-500">{emptySelectionMessage}</div> : configured && !appsReady && !namespaceUnavailable ? <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div> : null}
    </div>
  </Modal>;
}

function MetricCard({ metric, series, hours, rangeEnd, loading }: ChartWindow & { metric: (typeof METRICS)[number]; series?: MatrixSeries }) {
  const validSeries = (series ?? []).filter((item) => item.values?.length);
  const latestSeries = [...validSeries].sort((left, right) => Number(right.values?.at(-1)?.[1]) - Number(left.values?.at(-1)?.[1]))[0];
  const values = (latestSeries?.values ?? []).map((point) => Number(point[1])).filter(Number.isFinite);
  const latest = values.at(-1);
  const Icon = metric.icon;
  const max = Math.max(...values, 1);
  const sparkline = values.map((value, index) => `${index / Math.max(1, values.length - 1) * 100},${18 - (value / max) * 14}`).join(' ');
  return <div className="group relative overflow-hidden rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md">
    <div className="absolute inset-x-0 top-0 h-0.5 opacity-70" style={{ backgroundColor: metric.color }} />
    <div className="flex items-center justify-between gap-2">
      <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-slate-500">{metric.label}{METRIC_HELP[metric.key] ? <HelpTooltip content={METRIC_HELP[metric.key]!} /> : null}</span>
      <div className="flex shrink-0 items-center gap-1">
        <MetricZoom title={metric.label} unit={metric.unit} hours={hours} rangeEnd={rangeEnd} loading={loading} series={[{ name: metric.label, values: latestSeries?.values ?? [], color: metric.color }]} />
        <Tooltip asChild content={latest === undefined ? metric.label : `${metric.label}：${formatNumber(latest)} ${metric.unit}`}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border" style={{ color: metric.color, backgroundColor: `${metric.color}0D`, borderColor: `${metric.color}20` }}><Icon className="h-4 w-4" /></span>
        </Tooltip>
      </div>
    </div>
    <div className="mt-3 flex items-baseline gap-1.5">
      <strong className="text-2xl font-semibold tracking-tight text-slate-900">{loading ? '—' : latest === undefined ? '暂无数据' : formatNumber(latest)}</strong>
      {latest !== undefined ? <span className="text-xs text-slate-400">{metric.unit}</span> : null}
    </div>
    <div className="mt-2 h-7">{values.length > 1 ? <svg viewBox="0 0 100 20" preserveAspectRatio="none" className="h-full w-full overflow-visible"><polyline points={sparkline} fill="none" stroke={metric.color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg> : null}</div>
  </div>;
}

function latestMetricValue(series?: MatrixSeries) {
  const points = series?.flatMap((item) => item.values ?? []) ?? [];
  const latest = points.reduce<[number, string] | undefined>((current, point) => !current || point[0] > current[0] ? point : current, undefined);
  const value = latest ? Number(latest[1]) : NaN;
  return Number.isFinite(value) ? value : undefined;
}

function RoleResourceCard({ title, help, cpuUsed, cpuLimit, memoryUsed, memoryLimit, slots, hours, rangeEnd, loading }: ChartWindow & {
  title: string; help: string; cpuUsed?: MatrixSeries; cpuLimit?: MatrixSeries; memoryUsed?: MatrixSeries; memoryLimit?: MatrixSeries; slots?: MatrixSeries;
}) {
  const slotsCount = latestMetricValue(slots);
  return <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm">
    <div className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-slate-700">{title}<HelpTooltip content={help} /></span><Cpu className="h-4 w-4 text-slate-400" /></div>
    <div className="mt-4 space-y-4">
      <ResourceUsageRow label="CPU" chartTitle={title + ' CPU'} hours={hours} rangeEnd={rangeEnd} used={cpuUsed} limit={cpuLimit} unit="核" loading={loading} />
      <ResourceUsageRow label="进程内存" chartTitle={title + ' 进程内存'} hours={hours} rangeEnd={rangeEnd} used={memoryUsed} limit={memoryLimit} unit="GiB" loading={loading} />
    </div>
    {title === 'TaskManager' && slotsCount !== undefined ? (
      <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
        <span>Task Slots <strong className="ml-1 text-slate-700">{formatNumber(slotsCount)}</strong></span>
        <MetricZoom title="TaskManager Slots 总数" unit="个" hours={hours} rangeEnd={rangeEnd} loading={loading} series={[{ name: 'Task Slots', values: slots?.[0]?.values ?? [], color: '#64748b' }]} />
      </div>
    ) : null}
  </div>;
}

function ResourceUsageRow({ label, chartTitle, used, limit, unit, hours, rangeEnd, loading }: ChartWindow & { label: string; chartTitle: string; used?: MatrixSeries; limit?: MatrixSeries; unit: string }) {
  const usedValue = latestMetricValue(used);
  const limitValue = latestMetricValue(limit);
  const usagePercent = usedValue !== undefined && limitValue !== undefined && limitValue > 0 ? usedValue / limitValue * 100 : undefined;
  const width = Math.min(100, Math.max(0, usagePercent ?? 0));
  const barColor = usagePercent !== undefined && usagePercent >= 90 ? 'bg-rose-500' : usagePercent !== undefined && usagePercent >= 80 ? 'bg-amber-500' : 'bg-teal-600';
  return <div>
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs font-medium text-slate-500">{label}</span>
      <div className="flex items-center gap-1">
        <span className="text-xs text-slate-500">
          <strong className="text-base font-semibold text-slate-900">{loading ? '—' : usedValue === undefined ? '暂无数据' : formatResourceValue(usedValue, unit)}</strong>
          {' / '}{loading ? '—' : limitValue === undefined ? '—' : formatResourceValue(limitValue, unit)} {unit}
          {usagePercent !== undefined ? <span className="ml-2">{formatNumber(usagePercent)}%</span> : null}
        </span>
        <MetricZoom title={chartTitle} unit={unit} hours={hours} rangeEnd={rangeEnd} loading={loading} series={[
          { name: '已用', values: used?.[0]?.values ?? [], color: '#0f766e' },
          { name: '上限', values: limit?.[0]?.values ?? [], color: '#94a3b8' },
        ]} />
      </div>
    </div>
    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full transition-[width] ${barColor}`} style={{ width: `${width}%` }} /></div>
  </div>;
}

function MetricZoom(props: MetricChartProps) {
  const [open, setOpen] = useState(false);
  const label = `放大查看 ${props.title}`;
  return <>
    <Tooltip asChild content={label}>
      <button type="button" aria-label={label} onClick={() => setOpen(true)} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400">
        <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </Tooltip>
    {open ? <Modal open onOpenChange={setOpen} title={props.title} size="wide" showFooter={false} overlayClassName="z-[110]">
      <MetricChart {...props} expanded />
    </Modal> : null}
  </>;
}

function MetricChart({ title, unit, hours, rangeEnd, series, loading, expanded = false }: MetricChartProps & { expanded?: boolean }) {
  const chartId = `flink-chart-${useId().replace(/:/g, '')}`;
  const [hover, setHover] = useState<{ x: number; y: number; timestamp: number } | null>(null);
  const chartSeries = series.map((item) => ({
    ...item,
    values: item.values.filter(([timestamp, value]) => Number.isFinite(timestamp) && Number.isFinite(Number(value))),
  }));
  const all = chartSeries.flatMap((item) => item.values.map(([, value]) => Number(value)));
  const max = unit === '%' ? 100 : Math.max(...all, 1);
  const times = chartSeries.flatMap((item) => item.values.map(([timestamp]) => timestamp));
  const minTime = rangeEnd - hours * 3600;
  const maxTime = rangeEnd;
  const paths = chartSeries.map((item) => {
    const points = item.values.map((point) => ({ x: maxTime === minTime ? 50 : (point[0] - minTime) / (maxTime - minTime) * 100, y: 36 - (Number(point[1]) / max) * 30 }));
    let line = points.length ? `M ${points[0].x},${points[0].y}` : '';
    for (let index = 1; index < points.length; index++) {
      const previous = points[index - 1];
      const current = points[index];
      const middle = (previous.x + current.x) / 2;
      line += ` C ${middle},${previous.y} ${middle},${current.y} ${current.x},${current.y}`;
    }
    const area = points.length ? `${line} L ${points.at(-1)?.x},38 L ${points[0].x},38 Z` : '';
    return { ...item, line, area };
  });
  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    if (!times.length) return;
    const targetTime = minTime + ratio * (maxTime - minTime);
    const timestamp = times.reduce((nearest, time) => Math.abs(time - targetTime) < Math.abs(nearest - targetTime) ? time : nearest, times[0]);
    const x = maxTime === minTime ? 50 : (timestamp - minTime) / (maxTime - minTime) * 100;
    setHover({ x, y: Math.max(8, Math.min(78, (event.clientY - rect.top) / rect.height * 100)), timestamp });
  };
  const hoverValues = hover ? chartSeries.flatMap((item) => {
    const point = item.values.find(([timestamp]) => timestamp === hover.timestamp);
    return point ? [{ name: item.name, color: item.color, point }] : [];
  }) : [];
  const heapUsed = Number(hoverValues.find((entry) => entry.name === '已用')?.point[1]);
  const heapLimit = Number(hoverValues.find((entry) => entry.name === '上限')?.point[1]);
  const heapUsagePercent = title.endsWith('JVM 堆内存') && Number.isFinite(heapUsed) && Number.isFinite(heapLimit) && heapLimit > 0
    ? heapUsed / heapLimit * 100
    : undefined;
  const formatTime = (time: number) => Number.isFinite(time) ? new Date(time * 1000).toLocaleString('zh-CN', { ...(new Date(minTime * 1000).toDateString() !== new Date(maxTime * 1000).toDateString() ? { month: '2-digit', day: '2-digit' } : {}), hour: '2-digit', minute: '2-digit' }) : '--:--';
  const tickCount = hours >= 24 ? 7 : hours >= 6 ? 5 : 3;
  const timeTicks = Array.from({ length: tickCount }, (_, index) => {
    const ratio = index / (tickCount - 1);
    return { x: ratio * 100, label: formatTime(minTime + ratio * (maxTime - minTime)) };
  });
  return <section className={expanded ? 'min-w-0' : 'min-w-0 rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm transition hover:shadow-md'}>
    <div className="flex items-start justify-between gap-3">
      <div>
        {!expanded ? <div className="flex items-center gap-1.5"><h3 className="text-sm font-bold text-slate-800">{title}</h3>{CHART_HELP[title] ? <HelpTooltip content={CHART_HELP[title]} /> : null}</div> : null}
        <p className="mt-1 text-[11px] text-slate-400">纵轴：{unit}{unit === '%' ? ' · 固定 0–100%' : ' · 自动缩放'}</p>
      </div>
      <div className="flex items-center gap-2">
        {loading ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : null}
        {!expanded ? <MetricZoom title={title} unit={unit} hours={hours} rangeEnd={rangeEnd} series={series} loading={loading} /> : null}
      </div>
    </div>
    <div className={`relative mt-4 overflow-hidden rounded-lg bg-gradient-to-b from-slate-50 to-white px-2 pt-3 ${expanded ? 'h-[min(55vh,32rem)] min-h-48' : 'h-44'}`} onPointerMove={handlePointerMove} onPointerLeave={() => setHover(null)}><div className="pointer-events-none absolute inset-y-3 left-2 z-[1] flex w-14 flex-col justify-between bg-gradient-to-r from-slate-50 via-slate-50/90 to-transparent py-0.5 pr-1 text-[9px] tabular-nums text-slate-500"><span>{formatNumber(max)} {unit}</span><span>{formatNumber(max / 2)} {unit}</span><span>0 {unit}</span></div><svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-full w-full overflow-visible"><defs>{paths.map((line, index) => <linearGradient key={line.name} id={`${chartId}-${index}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={line.color} stopOpacity=".12" /><stop offset="100%" stopColor={line.color} stopOpacity="0" /></linearGradient>)}</defs><path d="M0 36 H100 M0 21 H100 M0 6 H100" stroke="#e2e8f0" strokeWidth=".35" vectorEffect="non-scaling-stroke" />{timeTicks.slice(1, -1).map((tick) => <path key={tick.x} d={`M ${tick.x} 6 V 36`} stroke="#e2e8f0" strokeWidth=".3" vectorEffect="non-scaling-stroke" />)}{paths.map((line, index) => <g key={line.name}><path d={line.area} fill={`url(#${chartId}-${index})`} /><path d={line.line} fill="none" stroke={line.color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></g>)}{hover ? <path d={`M ${hover.x} 4 V 37`} stroke="#64748b" strokeWidth=".45" strokeDasharray="1.2 1.2" vectorEffect="non-scaling-stroke" /> : null}</svg>{hover && hoverValues.length ? <div className="pointer-events-none absolute z-10 min-w-36 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-[11px] shadow-lg" style={{ left: `${Math.min(hover.x, 72)}%`, top: `${Math.min(hover.y, 55)}%` }}><div className="mb-1 font-medium text-slate-400">{formatTime(hover.timestamp)}</div>{hoverValues.map((entry) => <div key={entry.name} className="flex items-center justify-between gap-4"><span className="flex items-center gap-1.5 text-slate-600"><i className="h-2 w-2 rounded-full" style={{ backgroundColor: entry.color }} />{entry.name}</span><strong className="text-slate-900">{formatNumber(Number(entry.point[1]))} {unit}{entry.name === '已用' && heapUsagePercent !== undefined ? `（${formatNumber(heapUsagePercent)}%）` : ''}</strong></div>)}</div> : null}{!loading && all.length === 0 ? <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">暂无指标数据</div> : null}</div><div className="ml-14 mt-1 grid text-[9px] tabular-nums text-slate-400" style={{ gridTemplateColumns: `repeat(${tickCount}, minmax(0, 1fr))` }}>{timeTicks.map((tick, index) => <span key={tick.x} className={`${index === 0 ? 'text-left' : index === tickCount - 1 ? 'text-right' : 'text-center'} whitespace-nowrap`}>{tick.label}</span>)}</div><div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">{series.map((item) => <span key={item.name} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500"><i className="h-2 w-2 rounded-full ring-2 ring-white shadow-sm" style={{ backgroundColor: item.color }} />{item.name}</span>)}</div></section>;
}

function HelpTooltip({ content }: { content: string }) {
  return <Tooltip asChild side="top" content={content} tooltipClassName="max-w-72 whitespace-normal text-left leading-4">
    <button type="button" aria-label="指标说明" className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-slate-400 outline-none hover:text-slate-600 focus-visible:ring-2 focus-visible:ring-blue-400"><Info className="h-3.5 w-3.5" /></button>
  </Tooltip>;
}

function formatNumber(value: number) { return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(value); }
function formatResourceValue(value: number, unit: string) {
  return unit === '核'
    ? new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 3 }).format(value)
    : formatNumber(value);
}
function toPrometheusJobLabel(value: string) { return value.replace(/[^a-zA-Z0-9:_]/g, '_'); }
