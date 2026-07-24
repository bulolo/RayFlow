'use client';

import { Tooltip } from '@/components/ui';
import { Boxes, Loader2, RefreshCw, Terminal } from 'lucide-react';
import { useState } from 'react';
import {
  type FlinkJobExecutionResponse,
  type FlinkJobResponse,
  type FlinkK8sDiagnosticsResponse,
  useGetFlinkK8sDiagnostics,
} from '@/shared/api';
import { Button, Modal } from '@/components/ui';
import { Badge } from '@/features/development/components/job-editor-shared';
import { statusTone } from '@/shared/ui/status-tone';
import { formatBackendUtcDateTime } from '@/lib/date';

type DiagnosticsTab = 'overview' | 'pods' | 'events' | 'logs' | 'manifest';

export function K8sDiagnosticsModal({ job, onClose, open, row }: {
  job: FlinkJobResponse | null;
  onClose: () => void;
  open: boolean;
  row: FlinkJobExecutionResponse | null;
}) {
  const [activeTab, setActiveTab] = useState<DiagnosticsTab>('overview');
  const diagnostics = useGetFlinkK8sDiagnostics(job?.id ?? 0, { executionId: row?.id }, {
    query: { enabled: open && Boolean(job?.id && row?.id), refetchOnMount: 'always' },
  });
  const data = diagnostics.data;
  const tabs: Array<{ key: DiagnosticsTab; label: string }> = [
    { key: 'overview', label: '概览' },
    { key: 'pods', label: 'Pod' },
    { key: 'events', label: '事件' },
    { key: 'logs', label: '日志' },
    { key: 'manifest', label: 'Manifest' },
  ];

  return (
    <Modal open={open} onOpenChange={(nextOpen) => { if (!nextOpen) onClose(); }}
      title={row?.id ? `K8s 诊断 #${row.id}` : 'K8s 诊断'}
      titleExtra={<Badge tone={statusTone(data?.operatorStatus || row?.status)}>{data?.operatorStatus || row?.status || '未知'}</Badge>}
      showSubmit={false} cancelLabel="关闭" size="wide" className="h-[88vh]" bodyClassName="overflow-hidden p-0">
      <div className="flex h-full min-h-0 flex-col">
        <div className="grid shrink-0 grid-cols-1 gap-2 border-b border-border-subtle bg-slate-50/80 p-4 text-xs md:grid-cols-4">
          <InfoCard label="Namespace" value={data?.namespaceName || '-'} />
          <InfoCard label="FlinkDeployment" value={data?.deploymentName || row?.k8sDeploymentName || '-'} mono />
          <InfoCard label="Job State" value={data?.jobState || '-'} />
          <InfoCard label="JM 状态" value={data?.jobManagerDeploymentStatus || '-'} />
        </div>
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-subtle bg-white px-4">
          <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
            {tabs.map((tab) => (
              <button key={tab.key} type="button"
                className={`h-7 rounded px-3 text-xs font-bold transition-colors ${activeTab === tab.key ? 'bg-white text-slate-900 shadow-sm' : 'text-muted-foreground hover:text-slate-900'}`}
                onClick={() => setActiveTab(tab.key)}>{tab.label}</button>
            ))}
          </div>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs"
            onClick={() => void diagnostics.refetch()} disabled={diagnostics.isFetching}>
            <RefreshCw className={`h-3.5 w-3.5 ${diagnostics.isFetching ? 'animate-spin' : ''}`} />刷新
          </Button>
        </div>
        {diagnostics.isLoading ? (
          <div className="flex min-h-0 flex-1 items-center justify-center text-sm font-semibold text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />正在加载 K8s 诊断...
          </div>
        ) : diagnostics.isError ? (
          <div className="min-h-0 flex-1 overflow-auto p-5">
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm font-semibold leading-6 text-rose-700">
              K8s 诊断读取失败，请确认运行时 KubeConfig、Namespace 和权限配置是否正确。
            </div>
          </div>
        ) : activeTab === 'overview' ? <DiagnosticsOverview data={data} />
          : activeTab === 'pods' ? <PodsPanel data={data} />
            : activeTab === 'events' ? <EventsPanel data={data} />
              : activeTab === 'logs' ? <CodePanel title="JobManager 最近日志" content={data?.jobManagerLog || '暂无 JobManager 日志。'} />
                : <CodePanel title="FlinkDeployment Manifest" content={data?.manifest || '暂无 Manifest。'} />}
      </div>
    </Modal>
  );
}

function InfoCard({ label, mono = false, value }: { label: string; mono?: boolean; value: string }) {
  return <div className="min-w-0 rounded-md bg-white px-3 py-2">
    <div className="text-[10px] font-bold uppercase text-muted-foreground">{label}</div>
    <Tooltip asChild content={value}><div className={`mt-1 truncate text-[11px] font-semibold text-slate-700 ${mono ? 'font-mono' : ''}`}>{value}</div></Tooltip>
  </div>;
}

function DiagnosticsOverview({ data }: { data?: FlinkK8sDiagnosticsResponse }) {
  const podCount = data?.pods?.length ?? 0;
  const eventCount = data?.events?.length ?? 0;
  const hasError = Boolean(data?.error || data?.message || data?.pods?.some((pod) => pod.reason || pod.message));
  return <div className="min-h-0 flex-1 overflow-auto bg-white p-5">
    <div className={`mb-4 flex items-start gap-3 rounded-lg border p-4 ${hasError ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-100 bg-emerald-50 text-emerald-900'}`}>
      <Boxes className={`mt-0.5 h-6 w-6 shrink-0 ${hasError ? 'text-amber-600' : 'text-emerald-600'}`} />
      <div className="min-w-0"><div className="text-base font-bold">{data?.available === false ? 'FlinkDeployment 不存在' : 'K8s Application 诊断摘要'}</div>
        <div className="mt-1 text-sm font-medium leading-6 opacity-80">{data?.error || data?.message || `已读取 ${podCount} 个相关 Pod、${eventCount} 条最近事件。`}</div></div>
    </div>
    <div className="grid gap-3 text-sm md:grid-cols-2">
      <InfoBlock label="Operator 状态" value={data?.operatorStatus || '-'} />
      <InfoBlock label="Lifecycle" value={data?.lifecycleState || '-'} />
      <InfoBlock label="镜像" value={data?.image || '-'} mono />
      <InfoBlock label="JAR URI" value={data?.jarUri || '-'} mono />
      <InfoBlock label="入口类" value={data?.entryClass || '-'} mono />
      <InfoBlock label="并行度 / Upgrade" value={`${data?.parallelism ?? '-'} / ${data?.upgradeMode || '-'}`} />
      <InfoBlock label="JobManager 资源" value={`${data?.jobManagerMemory || '-'} / ${data?.jobManagerCpu || '-'} CPU`} />
      <InfoBlock label="TaskManager 资源" value={`${data?.taskManagerMemory || '-'} / ${data?.taskManagerCpu || '-'} CPU / Slots ${data?.taskSlots || '-'}`} />
    </div>
  </div>;
}

function InfoBlock({ label, mono = false, value }: { label: string; mono?: boolean; value: string }) {
  return <div className="min-w-0 rounded-lg border border-border bg-slate-50 p-4">
    <div className="text-xs font-bold text-muted-foreground">{label}</div>
    <div className={`mt-2 break-all text-sm font-semibold leading-6 text-slate-800 ${mono ? 'font-mono text-xs' : ''}`}>{value}</div>
  </div>;
}

function PodsPanel({ data }: { data?: FlinkK8sDiagnosticsResponse }) {
  const pods = data?.pods ?? [];
  return <div className="min-h-0 flex-1 overflow-auto bg-white p-5">{pods.length ? <div className="space-y-3">
    {pods.map((pod) => <div key={pod.name} className="rounded-lg border border-border bg-slate-50 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2"><div className="break-all font-mono font-bold text-slate-800">{pod.name}</div>
        <Badge tone={pod.ready ? 'success' : pod.phase === 'Failed' ? 'danger' : 'warning'}>{pod.ready ? 'READY' : pod.phase || 'UNKNOWN'}</Badge></div>
      <div className="mt-3 grid gap-2 md:grid-cols-3"><InfoCard label="节点" value={pod.nodeName || '-'} /><InfoCard label="重启次数" value={String(pod.restartCount ?? 0)} /><InfoCard label="启动时间" value={formatBackendUtcDateTime(pod.startTime)} /></div>
      {pod.reason || pod.message ? <div className="mt-3 rounded-md border border-amber-100 bg-amber-50 px-3 py-2 font-semibold leading-5 text-amber-800">{[pod.reason, pod.message].filter(Boolean).join('：')}</div> : null}
    </div>)}
  </div> : <EmptyDiagnostics text="未找到相关 Pod。可能 FlinkDeployment 尚未调度，或 Operator 未给 Pod 打上可识别标签。" />}</div>;
}

function EventsPanel({ data }: { data?: FlinkK8sDiagnosticsResponse }) {
  const events = data?.events ?? [];
  return <div className="min-h-0 flex-1 overflow-auto bg-white p-5">{events.length ? <div className="space-y-3">
    {events.map((event, index) => <div key={`${event.timestamp}-${event.reason}-${index}`} className="rounded-lg border border-border bg-slate-50 p-4 text-xs">
      <div className="flex flex-wrap items-center gap-2"><Badge tone={event.type === 'Warning' ? 'danger' : 'success'}>{event.type || 'Event'}</Badge><span className="font-bold text-slate-800">{event.reason || '-'}</span><Tooltip asChild content={event.timestamp || undefined}><span className="text-muted-foreground">{formatBackendUtcDateTime(event.timestamp)}</span></Tooltip></div>
      <div className="mt-2 text-[11px] font-semibold text-muted-foreground">{event.involvedObjectKind || '-'} / {event.involvedObjectName || '-'} · {event.count ?? 1} 次</div>
      <div className="mt-2 whitespace-pre-wrap break-words text-sm font-medium leading-6 text-slate-700">{event.message || '-'}</div>
    </div>)}
  </div> : <EmptyDiagnostics text="未找到相关 Kubernetes Event。" />}</div>;
}

function CodePanel({ content, title }: { content: string; title: string }) {
  return <div className="flex min-h-0 flex-1 flex-col bg-slate-950">
    <div className="flex h-10 shrink-0 items-center gap-2 border-b border-slate-800 px-4 text-xs font-bold text-zinc-400"><Terminal className="h-3.5 w-3.5 text-amber-500" />{title}</div>
    <pre className="min-h-0 flex-1 overflow-auto p-5 font-mono text-[12px] leading-5 text-slate-100">{content}</pre>
  </div>;
}

function EmptyDiagnostics({ text }: { text: string }) {
  return <div className="rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-8 text-center text-xs font-semibold text-muted-foreground">{text}</div>;
}
