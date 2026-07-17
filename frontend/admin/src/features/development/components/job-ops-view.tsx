'use client';

import { useMemo, useState } from 'react';
import { Activity, ArrowDown, ArrowUp, BookOpen, Camera, Check, CheckSquare, ChevronDown, ChevronsUpDown, Copy, Download, ExternalLink, Layers3, Loader2, Pencil, Play, Rocket, Search, Square, Trash2, X } from 'lucide-react';
import {
  type FlinkJobResponse,
  type FlinkRuntimeResponse,
  useGetFlinkK8sDiagnostics,
  useListNotificationChannels,
} from '@/shared/api';
import { TableEmpty, TablePagination, TableShell } from '@/components/data-display/table-shell';
import { useAuthStore } from '@/stores/auth-store';
import { Badge, Button, Tooltip, Modal, Field, SelectField } from '@/components/ui';
import { getFlinkUiUrl } from '@/features/development/lib/flink-ui';
import { isActiveJobStatus, jobStatusLabel, jobStatusTone, jobTypeLabel, runtimeModeLabel, submitTypeLabel } from '@/features/development/lib/job-labels';
import type { ExtendedFlinkJob } from '@/types/extended';
import { isK8sApplicationJob } from '@/features/development/lib/execution-mode';
import type { OpsSortField, OpsSortOrder } from '@/features/development/hooks/use-development-ops-state';
import { formatBackendUtcDateTime } from '@/lib/date';
import { useMutation } from '@tanstack/react-query';
import { customFetch } from '@/shared/api/client';
import { toast } from 'sonner';

export type OpsColumnFilterOption = {
  key: string;
  label: string;
};

function SortHeader({
  field,
  label,
  onChange,
  sortField,
  sortOrder,
}: {
  field: OpsSortField;
  label: string;
  onChange: (field: OpsSortField) => void;
  sortField: OpsSortField;
  sortOrder: OpsSortOrder;
}) {
  const active = field === sortField;
  const Icon = active ? (sortOrder === 'asc' ? ArrowUp : ArrowDown) : ChevronsUpDown;
  return (
    <button
      type="button"
      onClick={() => onChange(field)}
      className={`inline-flex items-center gap-1 rounded px-1 py-1 transition ${active ? 'text-primary' : 'text-slate-500 hover:text-slate-800'}`}
      aria-label={`${label}排序，${active ? (sortOrder === 'asc' ? '升序' : '降序') : '未启用'}`}
    >
      <span>{label}</span>
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

function RuntimeModeIcon({ jobType, mode }: { jobType?: string; mode?: string }) {
  if (jobType !== 'SQL' && jobType !== 'JAR') {
    return null;
  }
  const isBatch = mode === 'BATCH';
  const Icon = isBatch ? Layers3 : Activity;
  return (
    <Tooltip content={runtimeModeLabel(mode)}>
      <span
        className={[
          'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border',
          isBatch
            ? 'border-amber-200 bg-amber-50 text-amber-700'
            : 'border-sky-200 bg-sky-50 text-sky-700',
        ].join(' ')}
        aria-label={runtimeModeLabel(mode)}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
    </Tooltip>
  );
}

function formatResourceValue(value?: number | string) {
  if (value === undefined || value === null || value === '') {
    return '-';
  }
  return String(value);
}

function formatCpu(value?: number) {
  if (value === undefined || value === null) {
    return '-';
  }
  return `${value}C`;
}

function RuntimeResourceCell({ job }: { job: FlinkJobResponse }) {
  const parallelism = formatResourceValue(job.parallelism ?? 1);
  const jobManager = `${formatResourceValue(job.jobManagerMemory)} / ${formatCpu(job.jobManagerCpu)}`;
  const taskManager = `${formatResourceValue(job.taskManagerMemory)} / ${formatCpu(job.taskManagerCpu)} / Slots ${formatResourceValue(job.taskSlots)}`;

  return (
    <Tooltip
      content={(
        <div className="space-y-1 text-left">
          <div>并行度：{parallelism}</div>
          <div>JobManager：{jobManager}</div>
          <div>TaskManager：{taskManager}</div>
        </div>
      )}
      tooltipClassName="whitespace-normal"
    >
      <div className="min-w-[150px] space-y-1 text-xs font-semibold text-slate-500">
        <div className="flex items-center gap-1.5">
          <span className="w-7 shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-center text-[10px] font-bold text-slate-500">P</span>
          <span className="truncate text-slate-700">{parallelism}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-7 shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-center text-[10px] font-bold text-blue-600">JM</span>
          <span className="truncate">{jobManager}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="w-7 shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-center text-[10px] font-bold text-emerald-600">TM</span>
          <span className="truncate">{taskManager}</span>
        </div>
      </div>
    </Tooltip>
  );
}

function splitJobTags(tags?: string) {
  return (tags ?? '')
    .split(/[,\s，]+/)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function JobTags({ tags, onSelect }: { tags?: string; onSelect: (tag: string) => void }) {
  const items = splitJobTags(tags);
  if (!items.length) {
    return null;
  }
  return (
    <Tooltip content={items.join(' / ')}>
      <div className="flex flex-wrap items-center gap-1.5">
        {items.map((tag) => {
          const isTest = tag.toLowerCase() === 'test';
          return (
            <button
              key={tag}
              type="button"
              onClick={() => onSelect(tag)}
              className={`inline-flex max-w-[120px] truncate rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition ${
                isTest
                  ? 'border-rose-200 bg-rose-50 text-rose-700 hover:border-rose-400 hover:bg-rose-100 hover:text-rose-800'
                  : 'border-slate-200 bg-white text-slate-500 hover:border-primary/30 hover:bg-primary/5 hover:text-primary'
              }`}
              aria-label={`按标签 ${tag} 筛选`}
            >
              {tag}
            </button>
          );
        })}
      </div>
    </Tooltip>
  );
}

function actionButtonClass(enabled: boolean, tone: 'blue' | 'green' | 'red' | 'slate' | 'violet') {
  if (!enabled) {
    return 'h-7 w-7 border border-slate-200 bg-slate-50 p-0 text-slate-300';
  }
  const styles = {
    blue: 'border border-blue-200 bg-blue-50 text-blue-600 hover:bg-blue-100 hover:text-blue-700',
    green: 'border border-emerald-200 bg-emerald-50 text-emerald-600 hover:bg-emerald-100 hover:text-emerald-700',
    red: 'border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100 hover:text-rose-700',
    slate: 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900',
    violet: 'border border-violet-200 bg-violet-50 text-violet-600 hover:bg-violet-100 hover:text-violet-700',
  } as const;
  return `h-7 w-7 p-0 ${styles[tone]}`;
}

function actionTooltip(base: string, enabled: boolean, reason: string) {
  return enabled ? base : `${base}不可用：${reason}`;
}

function K8sOpsSummary({ job }: { job: FlinkJobResponse }) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const enabled = hasToken && Boolean(job.id && job.flinkJobId) && isK8sApplicationJob(job);
  const diagnostics = useGetFlinkK8sDiagnostics(
    job.id ?? 0,
    {},
    {
      query: {
        enabled,
        refetchInterval: isActiveJobStatus(job.status) ? 8000 : false,
        retry: false,
      },
    },
  );
  if (!isK8sApplicationJob(job)) {
    return <span className="text-xs font-semibold text-slate-300 select-none">-</span>;
  }
  if (!job.flinkJobId) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-400 shadow-sm select-none">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-300" />
        K8s 未运行
      </span>
    );
  }
  if (diagnostics.isLoading || diagnostics.isFetching) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-blue-100 bg-blue-50/20 px-2 py-1 text-[10px] font-bold text-blue-500 shadow-sm select-none">
        <Loader2 className="h-3 w-3 animate-spin text-blue-500" />
        K8s 同步中
      </span>
    );
  }
  if (diagnostics.isError) {
    return (
      <Tooltip content="K8s 诊断读取失败，请检查运行时权限或执行记录。" side="top">
        <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700 shadow-sm cursor-help select-none">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
          K8s 诊断失败
        </span>
      </Tooltip>
    );
  }
  const data = diagnostics.data;
  const pods = data?.pods ?? [];
  const readyPods = pods.filter((pod) => pod.ready).length;
  const restarts = pods.reduce((sum, pod) => sum + (pod.restartCount ?? 0), 0);
  const latestWarning = (data?.events ?? []).find((event) => event.type === 'Warning');
  const status = data?.operatorStatus || data?.jobState || 'UNKNOWN';

  // Determine styling based on status and health
  const normalized = status.toUpperCase();
  let tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral' = 'neutral';
  let dotClass = 'bg-slate-400';

  if (
    normalized.includes('FAIL') ||
    normalized.includes('ERROR') ||
    normalized.includes('DEGRADED') ||
    (pods.length > 0 && readyPods === 0)
  ) {
    tone = 'danger';
    dotClass = 'bg-rose-500';
  } else if (pods.length > 0 && readyPods < pods.length) {
    tone = 'warning';
    dotClass = 'bg-amber-500 animate-pulse';
  } else if (
    normalized.includes('DEPLOY') ||
    normalized.includes('UPGRAD') ||
    normalized.includes('RECONCILE') ||
    normalized.includes('SUSPEND') ||
    normalized.includes('PENDING')
  ) {
    tone = 'info';
    dotClass = 'bg-blue-500 animate-pulse';
  } else if (
    normalized.includes('RUNN') ||
    normalized.includes('STABL') ||
    normalized.includes('READ') ||
    normalized.includes('OK')
  ) {
    tone = 'success';
    dotClass = 'bg-emerald-500';
  }

  const containerStyles = {
    success: 'border-emerald-100 bg-emerald-50/30 text-emerald-700',
    info: 'border-blue-100 bg-blue-50/30 text-blue-700',
    warning: 'border-amber-100 bg-amber-50/30 text-amber-700',
    danger: 'border-rose-100 bg-rose-50/30 text-rose-700',
    neutral: 'border-slate-200 bg-slate-50 text-slate-700',
  }[tone];

  const textStyles = {
    success: 'text-emerald-700',
    info: 'text-blue-700',
    warning: 'text-amber-700',
    danger: 'text-rose-700',
    neutral: 'text-slate-700',
  }[tone];

  const isPodWarning = pods.length > 0 && readyPods < pods.length;
  const podClass = isPodWarning
    ? readyPods === 0
      ? 'text-rose-600 font-semibold'
      : 'text-amber-600 font-semibold'
    : 'text-slate-500';

  const restartClass = restarts > 0
    ? restarts > 5
      ? 'text-rose-600 font-bold'
      : 'text-amber-600 font-semibold'
    : 'text-slate-400';

  return (
    <Tooltip
      side="top"
      tooltipClassName="w-80 whitespace-pre-line text-left leading-5"
      content={[
        `Operator: ${status}`,
        `Pod: ${readyPods}/${pods.length}`,
        `Restart: ${restarts}`,
        latestWarning ? `最近事件: ${latestWarning.reason || '-'} ${latestWarning.message || ''}` : '最近事件: 暂无 Warning',
      ].join('\n')}
    >
      <div className={[
        'inline-flex min-w-[136px] flex-col gap-1 rounded-lg border px-2.5 py-1.5 shadow-sm transition hover:shadow-md cursor-help',
        containerStyles,
      ].join(' ')}>
        <div className="flex items-center gap-1.5">
          <span className={['h-1.5 w-1.5 rounded-full shrink-0', dotClass].join(' ')} />
          <span className={['truncate text-[10px] font-bold tracking-wide uppercase', textStyles].join(' ')}>
            {status}
          </span>
        </div>
        <div className="flex items-center gap-1 text-[10px] font-medium">
          <span className={podClass}>Pod {readyPods}/{pods.length}</span>
          <span className="text-slate-300">·</span>
          {restarts > 0 ? (
            <span className={restartClass}>Restart {restarts}</span>
          ) : (
            <span className="text-slate-400">Stable</span>
          )}
        </div>
      </div>
    </Tooltip>
  );
}

function publishActionTooltip(job: FlinkJobResponse, enabled: boolean, reason: string) {
  const action = isK8sApplicationJob(job) ? '发布当前保存定义并构建镜像' : '发布当前保存定义';
  if (!enabled) return `发布不可用：${reason}`;
  if (job.publishStatus === 'OUTDATED') return `${action}：存在未发布的新版本`;
  if (job.publishStatus === 'UNPUBLISHED') return `${action}：当前作业还没有发布版本`;
  return action;
}

function ColumnFilterHeader({
  activeValue,
  label,
  onChange,
  options,
}: {
  activeValue: string;
  label: string;
  onChange: (value: string) => void;
  options: OpsColumnFilterOption[];
}) {
  const [open, setOpen] = useState(false);
  const activeOption = options.find((option) => option.key === activeValue);
  const filtered = activeValue !== 'all';

  return (
    <div className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-semibold transition ${
          filtered ? 'bg-primary/8 text-primary' : 'text-slate-500 hover:bg-white hover:text-slate-800'
        }`}
        aria-expanded={open}
        aria-label={`${label}筛选，当前${activeOption?.label ?? '全部'}`}
      >
        <span>{label}</span>
        {filtered ? <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px]">{activeOption?.label}</span> : null}
        <ChevronDown className={`h-3.5 w-3.5 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open ? (
        <div className="absolute left-0 top-8 z-30 w-36 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg">
          {options.map((option) => {
            const active = option.key === activeValue;
            return (
              <button
                key={option.key}
                type="button"
                onClick={() => {
                  onChange(option.key);
                  setOpen(false);
                }}
                className={`flex h-8 w-full items-center justify-between rounded-md px-2 text-xs font-semibold transition ${
                  active ? 'bg-primary/8 text-primary' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span>{option.label}</span>
                {active ? <Check className="h-3.5 w-3.5" /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function JobOpsView({
  clusterNameById,
  clusterAddressById,
  jobs,
  jobNameKeyword,
  loading,
  operatingJobIds,
  onBatchCancel,
  onBatchExport,
  onBatchRun,
  onBatchSavepoint,
  onCancel,
  onCopy,
  onDelete,
  onEdit,
  onJobNameKeywordChange,
  onPageChange,
  onPageSizeChange,
  onPublish,
  onRefresh,
  onRun,
  onSavepoint,
  onSortChange,
  onStatusFilterChange,
  onTagKeywordChange,
  onUpdateJobTags,
  page,
  pageCount,
  pageSize,
  selectionMode,
  sortField,
  sortOrder,
  selectedJobIds,
  selectedJobId,
  selectedJobs,
  onSelectedJobIdsChange,
  onSelectionModeChange,
  onTypeFilterChange,
  onModeFilterChange,
  statusFilterOptions,
  statusFilterValue,
  tagKeyword,
  totalJobs,
  typeFilterOptions,
  typeFilterValue,
  modeFilterOptions,
  modeFilterValue,
  clusterList = [],
}: {
  clusterList?: FlinkRuntimeResponse[];
  clusterNameById: Map<number | undefined, string | undefined>;
  clusterAddressById: Map<number | undefined, string | undefined>;
  jobs: ExtendedFlinkJob[];
  jobNameKeyword: string;
  loading: boolean;
  operatingJobIds: Record<number, 'run' | 'debug' | 'publish' | 'cancel' | 'savepoint' | 'delete' | boolean>;
  onBatchCancel: (jobs: ExtendedFlinkJob[]) => void;
  onBatchExport: (jobs: ExtendedFlinkJob[]) => void;
  onBatchRun: (jobs: ExtendedFlinkJob[]) => void;
  onBatchSavepoint: (jobs: ExtendedFlinkJob[]) => void;
  onCancel: (job: FlinkJobResponse) => void;
  onCopy: (job: FlinkJobResponse) => void;
  onDelete: (job: FlinkJobResponse) => void;
  onEdit: (job: FlinkJobResponse) => void;
  onJobNameKeywordChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onPublish: (job: FlinkJobResponse) => void;
  onRefresh: () => void;
  onRun: (job: FlinkJobResponse) => void;
  onSavepoint: (job: FlinkJobResponse) => void;
  onSortChange: (field: OpsSortField) => void;
  onStatusFilterChange: (value: string) => void;
  onTagKeywordChange: (value: string) => void;
  onUpdateJobTags: (job: FlinkJobResponse, tags: string) => Promise<void>;
  page: number;
  pageCount: number;
  pageSize: number;
  selectionMode: boolean;
  sortField: OpsSortField;
  sortOrder: OpsSortOrder;
  selectedJobIds: number[];
  selectedJobId?: number;
  selectedJobs: ExtendedFlinkJob[];
  onSelectedJobIdsChange: (ids: number[]) => void;
  onSelectionModeChange: (enabled: boolean) => void;
  onTypeFilterChange: (value: string) => void;
  onModeFilterChange: (value: string) => void;
  statusFilterOptions: OpsColumnFilterOption[];
  statusFilterValue: string;
  tagKeyword: string;
  totalJobs: number;
  typeFilterOptions: OpsColumnFilterOption[];
  typeFilterValue: string;
  modeFilterOptions: OpsColumnFilterOption[];
  modeFilterValue: string;
}) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const [showMigrateModal, setShowMigrateModal] = useState(false);
  const [migrateJobName, setMigrateJobName] = useState('');
  const [migrateClusterId, setMigrateClusterId] = useState<number | undefined>(undefined);
  const [editingTagJobId, setEditingTagJobId] = useState<number | null>(null);
  const [actionMenuJobId, setActionMenuJobId] = useState<number | null>(null);
  const [tagDraft, setTagDraft] = useState('');
  const [savingTagJobId, setSavingTagJobId] = useState<number | null>(null);

  const migrateMutation = useMutation({
    mutationFn: (variables: { jobName: string; clusterId?: number }) =>
      customFetch<FlinkJobResponse>('/api/flink/jobs/migrate-streampark', {
        method: 'POST',
        body: JSON.stringify(variables),
      }),
    onSuccess: (data) => {
      toast.success(`作业 [${data.jobName}] 从 StreamPark 迁移/同步成功！`);
      setShowMigrateModal(false);
      setMigrateJobName('');
      onRefresh();
    },
    onError: (error: unknown) => {
      toast.error(error instanceof Error ? error.message : '迁移作业失败');
    },
  });

  const handleMigrateSubmit = () => {
    if (!migrateJobName.trim()) {
      toast.error('请输入 StreamPark 作业名称');
      return;
    }
    if (!migrateClusterId) {
      toast.error('请选择目标 Flink 运行时');
      return;
    }
    migrateMutation.mutate({
      jobName: migrateJobName.trim(),
      clusterId: migrateClusterId,
    });
  };

  const startEditingTags = (job: FlinkJobResponse) => {
    if (!job.id) return;
    setEditingTagJobId(job.id);
    setTagDraft(splitJobTags(job.jobTags).join(','));
  };

  const cancelEditingTags = () => {
    if (savingTagJobId !== null) return;
    setEditingTagJobId(null);
    setTagDraft('');
  };

  const saveTags = async (job: FlinkJobResponse) => {
    if (!job.id || savingTagJobId !== null) return;
    const normalizedTags = Array.from(new Set(splitJobTags(tagDraft))).join(',');
    if (normalizedTags === Array.from(new Set(splitJobTags(job.jobTags))).join(',')) {
      cancelEditingTags();
      return;
    }
    setSavingTagJobId(job.id);
    try {
      await onUpdateJobTags(job, normalizedTags);
      setEditingTagJobId(null);
      setTagDraft('');
    } finally {
      setSavingTagJobId(null);
    }
  };

  const clusterOptions = useMemo(() => {
    return [
      { label: '使用默认或内置运行时', value: '' },
      ...(clusterList ?? []).map((cluster) => ({
        label: cluster.clusterName ?? '-',
        value: String(cluster.id ?? ''),
      })),
    ];
  }, [clusterList]);

  const channels = useListNotificationChannels({ isPager: 0 }, { query: { enabled: hasToken } });
  const channelMap = useMemo(() => {
    const map = new Map<number, string>();
    (channels.data?.list ?? []).forEach((channel) => {
      if (channel.id) {
        map.set(channel.id, channel.name ?? '');
      }
    });
    return map;
  }, [channels.data?.list]);
  const selectableIds = jobs.map((job) => job.id).filter((id): id is number => Boolean(id));
  const allCurrentPageSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedJobIds.includes(id));
  const selectedRunningJobs = selectedJobs.filter((job) => job.status === 'RUNNING');
  const selectedRunnableJobs = selectedJobs.filter((job) => job.status !== 'RUNNING' && job.publishStatus === 'PUBLISHED');

  function toggleAllCurrentPage(checked: boolean) {
    if (checked) {
      onSelectedJobIdsChange(Array.from(new Set([...selectedJobIds, ...selectableIds])));
      return;
    }
    onSelectedJobIdsChange(selectedJobIds.filter((id) => !selectableIds.includes(id)));
  }

  function toggleJob(id: number, checked: boolean) {
    if (checked) {
      onSelectedJobIdsChange(Array.from(new Set([...selectedJobIds, id])));
      return;
    }
    onSelectedJobIdsChange(selectedJobIds.filter((selectedId) => selectedId !== id));
  }

  return (
    <section className="relative flex min-h-0 flex-1 flex-col bg-zinc-50/60">
      <div className="flex h-12 shrink-0 items-center border-b border-slate-200 bg-white px-4">
        <div>
          <div className="text-sm font-bold text-slate-900">作业运维列表</div>
          <div className="text-xs font-medium text-slate-400">面向巡检、发布、运行正式版本、保存点和快速编辑</div>
        </div>
      </div>
      <div className={`min-h-0 flex-1 overflow-auto p-4 ${selectionMode ? 'pb-24' : ''}`}>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <label className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={jobNameKeyword}
              onChange={(event) => onJobNameKeywordChange(event.target.value)}
              placeholder="搜索作业名称"
              className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition duration-150 focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </label>
          <Button
            type="button"
            size="sm"
            onClick={() => setShowMigrateModal(true)}
            className="h-9 px-3 gap-1.5 font-semibold text-xs border border-border bg-white text-slate-700 hover:bg-slate-50 transition"
          >
            <Download className="h-3.5 w-3.5" />
            StreamPark 迁移
          </Button>
          <label className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={tagKeyword}
              onChange={(event) => onTagKeywordChange(event.target.value)}
              placeholder="搜索标签"
              className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition duration-150 focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </label>
        </div>
        <TableShell className="min-h-[240px] flex flex-col justify-between">
          <table className="w-full min-w-[1240px] border-collapse text-left text-sm">
            <thead className="border-b border-border-subtle bg-slate-50/70 text-xs font-semibold text-slate-500">
              <tr>
                {selectionMode ? (
                  <th className="w-10 px-5 py-2">
                    <input
                      aria-label="选择当前页作业"
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/20"
                      checked={allCurrentPageSelected}
                      disabled={!selectableIds.length}
                      onChange={(event) => toggleAllCurrentPage(event.target.checked)}
                    />
                  </th>
                ) : null}
                <th className="px-5 py-2 font-semibold">
                  <SortHeader field="jobName" label="作业名称" onChange={onSortChange} sortField={sortField} sortOrder={sortOrder} />
                </th>
                <th className="px-5 py-2 font-semibold">
                  <ColumnFilterHeader
                    activeValue={typeFilterValue}
                    label="类型"
                    onChange={onTypeFilterChange}
                    options={typeFilterOptions}
                  />
                </th>
                <th className="px-5 py-2 font-semibold">
                  <ColumnFilterHeader
                    activeValue={modeFilterValue}
                    label="模式"
                    onChange={onModeFilterChange}
                    options={modeFilterOptions}
                  />
                </th>
                <th className="px-5 py-2 font-semibold">Flink 运行时</th>
                <th className="px-5 py-2 font-semibold">K8s 状态</th>
                <th className="px-5 py-2 font-semibold">运行资源</th>
                <th className="px-5 py-2 font-semibold">提交通道</th>
                <th className="px-5 py-2 font-semibold">告警</th>
                <th className="px-5 py-2 font-semibold">
                  <ColumnFilterHeader
                    activeValue={statusFilterValue}
                    label="状态"
                    onChange={onStatusFilterChange}
                    options={statusFilterOptions}
                  />
                </th>
                <th className="px-5 py-2 font-semibold">
                  <SortHeader field="updatedAt" label="更新时间" onChange={onSortChange} sortField={sortField} sortOrder={sortOrder} />
                </th>
                <th className="px-5 py-2 font-semibold">Flink UI</th>
                <th className="px-5 py-2 font-semibold">创建人</th>
                <th className="px-5 py-2 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle bg-white">
              {jobs.map((job) => {
                const jobId = job.id;
                const isRunningJob = job.status === 'RUNNING';
                const isSelected = jobId === selectedJobId;
                const isOperating = jobId ? Boolean(operatingJobIds[jobId]) : false;
                const currentOperation = jobId ? operatingJobIds[jobId] : undefined;
                const canPublish = !loading && !isRunningJob && !isOperating;
                const canRun = !loading && !isRunningJob && !isOperating && job.publishStatus === 'PUBLISHED';
                const canStop = !loading && isRunningJob && !isOperating;
                const canSavepoint = !loading && isRunningJob && !isOperating;
                const canEdit = !isOperating;
                const canDelete = !loading && !isRunningJob && !isOperating;
                const actionMenuOpen = Boolean(jobId && actionMenuJobId === jobId);
                const runDisabledReason = isRunningJob ? '作业正在运行' : job.publishStatus !== 'PUBLISHED' ? '请先发布版本' : '当前正在处理其他操作';
                const publishNeedsAttention = job.publishStatus !== 'PUBLISHED';
                return (
                  <tr key={jobId ?? job.jobName} className={isSelected ? 'bg-primary/5' : 'transition-colors hover:bg-slate-50/50'}>
                    {selectionMode ? (
                      <td className="px-5 py-2">
                        {jobId ? (
                          <input
                            aria-label={`选择作业 ${job.jobName ?? jobId}`}
                            type="checkbox"
                            className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/20"
                            checked={selectedJobIds.includes(jobId)}
                            onChange={(event) => toggleJob(jobId, event.target.checked)}
                          />
                        ) : null}
                      </td>
                    ) : null}
                    <td className="max-w-[260px] px-5 py-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Tooltip content={job.jobName || '未命名作业'}>
                          <button
                            type="button"
                            onClick={() => onEdit(job)}
                            className="block truncate text-left text-sm font-bold text-slate-900 hover:text-primary flex-1 min-w-0"
                            aria-label={job.jobName || '未命名作业'}
                          >
                            {job.jobName || '未命名作业'}
                          </button>
                        </Tooltip>
                        {job.docUrl ? (
                          <Tooltip content="查看文档">
                            <a
                              href={job.docUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-primary/20 bg-primary/5 text-primary transition hover:bg-primary/10"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <BookOpen className="h-3 w-3" />
                            </a>
                          </Tooltip>
                        ) : null}
                      </div>
                      {job.description ? (
                        <Tooltip content={job.description}>
                          <div className="mt-0.5 truncate text-xs font-medium text-slate-400">{job.description}</div>
                        </Tooltip>
                      ) : null}
                      <div className="mt-1">
                        {jobId && editingTagJobId === jobId ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              autoFocus
                              value={tagDraft}
                              onChange={(event) => setTagDraft(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  void saveTags(job);
                                }
                                if (event.key === 'Escape') {
                                  event.preventDefault();
                                  cancelEditingTags();
                                }
                              }}
                              placeholder="标签以逗号分隔"
                              className="h-7 min-w-0 flex-1 rounded-md border border-primary/40 bg-white px-2 text-xs outline-none ring-2 ring-primary/10 placeholder:text-slate-300"
                              aria-label={`${job.jobName ?? '作业'}标签`}
                              disabled={savingTagJobId === jobId}
                            />
                            <button
                              type="button"
                              onClick={() => void saveTags(job)}
                              disabled={savingTagJobId === jobId}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-600 transition hover:bg-emerald-100 disabled:opacity-50"
                              aria-label="保存标签"
                            >
                              {savingTagJobId === jobId ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                            </button>
                            <button
                              type="button"
                              onClick={cancelEditingTags}
                              disabled={savingTagJobId === jobId}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-50 disabled:opacity-50"
                              aria-label="取消修改标签"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="group/tags flex min-h-6 items-start gap-1.5">
                            <JobTags tags={job.jobTags} onSelect={onTagKeywordChange} />
                            {jobId ? (
                              <Tooltip content={job.jobTags ? '编辑标签' : '添加标签'}>
                                <button
                                  type="button"
                                  onClick={() => startEditingTags(job)}
                                  disabled={!canEdit}
                                  className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-dashed transition ${
                                    job.jobTags
                                      ? 'border-transparent text-slate-300 opacity-0 hover:border-slate-200 hover:bg-white hover:text-primary group-hover/tags:opacity-100 focus:opacity-100'
                                      : 'border-slate-200 bg-white text-slate-400 hover:border-primary/30 hover:text-primary'
                                  } disabled:cursor-not-allowed disabled:opacity-40`}
                                  aria-label={`${job.jobName ?? '作业'}快速编辑标签`}
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              </Tooltip>
                            ) : null}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-2 text-xs font-semibold text-slate-600">{jobTypeLabel(job.jobType)}</td>
                    <td className="px-5 py-2 text-xs font-semibold text-slate-600">
                      {job.jobType === 'SQL' || job.jobType === 'JAR' ? (
                        <div className="flex items-center gap-1.5">
                          <RuntimeModeIcon jobType={job.jobType} mode={job.runtimeMode} />
                          <span>{runtimeModeLabel(job.runtimeMode, 'short')}</span>
                        </div>
                      ) : (
                        <span>-</span>
                      )}
                    </td>
                    <td className="max-w-[180px] px-5 py-2 text-xs font-semibold text-slate-500">
                      <Tooltip content={job.clusterId ? clusterNameById.get(job.clusterId) || `Flink 运行时 ${job.clusterId}` : '未绑定'}>
                        <div className="truncate">
                          {job.clusterId ? clusterNameById.get(job.clusterId) || `Flink 运行时 ${job.clusterId}` : '未绑定'}
                        </div>
                      </Tooltip>
                    </td>
                    <td className="px-5 py-2">
                      <K8sOpsSummary job={job} />
                    </td>
                    <td className="px-5 py-2">
                      <RuntimeResourceCell job={job} />
                    </td>
                    <td className="px-5 py-2 text-xs font-semibold text-slate-500">{submitTypeLabel(job.submitType)}</td>
                    <td className="max-w-[150px] px-5 py-2 text-xs">
                      {job.alertChannelId ? (
                        <div className="truncate font-semibold text-slate-600">
                          {channelMap.get(job.alertChannelId) || '已启用'}
                          <span className="ml-1 text-[10px] font-bold text-muted-foreground">
                            ({(job.alertRule || 'FAILED').split(',').map(r => {
                              const ruleLabels: Record<string, string> = { FAILED: '失败', CANCELED: '取消', FINISHED: '完成' };
                              return ruleLabels[r.trim()] || r.trim();
                            }).join('/')})
                          </span>
                        </div>
                      ) : (
                        <span className="text-slate-400 font-medium">未配置</span>
                      )}
                    </td>
                    <td className="px-5 py-2">
                      <Badge tone={jobStatusTone(job.status)}>{jobStatusLabel(job.status)}</Badge>
                    </td>
                    <td className="whitespace-nowrap px-5 py-2 text-xs font-medium text-slate-500">
                      {formatBackendUtcDateTime(job.updatedAt)}
                    </td>
                    {(() => {
                      const address = job.clusterId ? clusterAddressById.get(job.clusterId) : undefined;
                      const isK8sApplication = (job.executionMode || '').toLowerCase().includes('k8s')
                        && (job.executionMode || '').toLowerCase().includes('application');
                      const showCurrentFlinkJobId = isActiveJobStatus(job.status) && Boolean(job.flinkJobId);
                      const showFlinkUi = isK8sApplication ? Boolean(job.flinkJobId) : showCurrentFlinkJobId;
                      if (showFlinkUi && job.id && job.flinkJobId) {
                        return (
                          <td className="px-5 py-2">
                            <Tooltip content={`打开 Flink UI · ${job.flinkJobId}`}>
                              <a
                                href={getFlinkUiUrl(address || '', job)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-7 items-center gap-1 rounded-md border border-primary/20 bg-primary/5 px-2 text-xs font-bold text-primary transition hover:bg-primary/10"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                打开
                              </a>
                            </Tooltip>
                          </td>
                        );
                      }
                      return (
                        <td className="px-5 py-2 text-xs text-slate-400">
                          <Tooltip content={job.flinkJobId && !showCurrentFlinkJobId ? '作业已结束，历史 Flink Job ID 请查看执行记录' : '当前没有运行中的 Flink Job'}>
                            <div className="inline-flex h-7 items-center rounded-md border border-slate-200 bg-slate-50 px-2 font-semibold">-</div>
                          </Tooltip>
                        </td>
                      );
                    })()}
                    <td className="max-w-[160px] px-5 py-2 text-xs font-semibold text-slate-500">
                      <Tooltip content={job.creatorName || (job.createdBy ? `用户 #${job.createdBy}` : '未知')}>
                        <div className="truncate">
                          {job.creatorName || (job.createdBy ? `用户 #${job.createdBy}` : '-')}
                        </div>
                      </Tooltip>
                    </td>
                    <td className="px-5 py-2">
                      <div className="flex justify-end gap-1.5">
                        <Tooltip content={publishActionTooltip(job, canPublish, isRunningJob ? '作业正在运行' : '当前正在处理其他操作')}>
                          <Button
                            size="sm"
                            variant="ghost"
                            className={`${actionButtonClass(canPublish, publishNeedsAttention ? 'violet' : 'slate')} relative h-7 w-7 p-0 flex items-center justify-center`}
                            disabled={!canPublish}
                            aria-label="发布"
                            onClick={() => onPublish(job)}
                          >
                            {publishNeedsAttention && canPublish ? (
                              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white" />
                            ) : null}
                            {currentOperation === 'publish' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Rocket className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </Tooltip>
                        <Tooltip content={actionTooltip('运行正式版本', canRun, runDisabledReason)}>
                          <Button
                            size="sm"
                            variant="ghost"
                            className={`${actionButtonClass(canRun, 'green')} h-7 w-7 p-0 flex items-center justify-center`}
                            disabled={!canRun}
                            aria-label="运行正式版本"
                            onClick={() => onRun(job)}
                          >
                            {currentOperation === 'run' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </Tooltip>
                        <Tooltip content={actionTooltip('停止', canStop, isRunningJob ? '当前正在处理其他操作' : '作业未运行')}>
                          <Button
                            size="sm"
                            variant="ghost"
                            className={`${actionButtonClass(canStop, 'red')} h-7 w-7 p-0 flex items-center justify-center`}
                            disabled={!canStop}
                            aria-label="停止"
                            onClick={() => onCancel(job)}
                          >
                            {currentOperation === 'cancel' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Square className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </Tooltip>
                        <div className="relative">
                          <button
                            type="button"
                            className="inline-flex h-7 min-w-9 items-center justify-center rounded-md border border-slate-300 bg-white px-2 text-base font-black leading-none text-slate-700 shadow-sm transition hover:bg-slate-100 hover:text-slate-950"
                            aria-label="更多操作"
                            aria-expanded={actionMenuOpen}
                            title="更多操作"
                            onClick={() => setActionMenuJobId(actionMenuOpen ? null : jobId ?? null)}
                          >
                            ⋮
                          </button>
                          {actionMenuOpen ? (
                            <div className="absolute right-0 top-8 z-30 w-32 rounded-lg border border-slate-200 bg-white p-1.5 text-left shadow-lg">
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => {
                                  setActionMenuJobId(null);
                                  onEdit(job);
                                }}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                编辑
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActionMenuJobId(null);
                                  onCopy(job);
                                }}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                              >
                                <Copy className="h-3.5 w-3.5" />
                                复制
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActionMenuJobId(null);
                                  onBatchExport([job]);
                                }}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                              >
                                <Download className="h-3.5 w-3.5" />
                                导出
                              </button>
                              <button
                                type="button"
                                disabled={!canSavepoint}
                                onClick={() => {
                                  setActionMenuJobId(null);
                                  onSavepoint(job);
                                }}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                                title={!canSavepoint ? (isRunningJob ? '当前正在处理其他操作' : '作业未运行，不能触发保存点') : undefined}
                              >
                                {currentOperation === 'savepoint' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                                保存点
                              </button>
                              <button
                                type="button"
                                disabled={!canDelete}
                                onClick={() => {
                                  setActionMenuJobId(null);
                                  onDelete(job);
                                }}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                                title={!canDelete ? (isRunningJob ? '作业正在运行，不能删除' : '当前正在处理其他操作') : undefined}
                              >
                                {currentOperation === 'delete' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                                删除
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!jobs.length ? (
                <TableEmpty colSpan={selectionMode ? 14 : 13} message="当前筛选暂无作业，可调整表头筛选或搜索条件" />
              ) : null}
            </tbody>
          </table>
          <TablePagination
            disabled={loading}
            end={Math.min(page * pageSize, totalJobs)}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            page={page}
            pageCount={pageCount}
            pageSize={pageSize}
            start={(page - 1) * pageSize + 1}
            total={totalJobs}
          />
        </TableShell>
      </div>
      {selectionMode ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-4">
          <div className="pointer-events-auto flex h-12 max-w-full items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 shadow-md">
            <div className="mr-1 flex h-8 items-center px-2 text-xs font-semibold text-slate-600">
              已选 <span className="mx-1 text-sm font-bold text-slate-900">{selectedJobs.length}</span> 项
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-slate-500"
              disabled={!selectedJobs.length}
              onClick={() => onSelectedJobIdsChange([])}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              清空
            </Button>
            <div className="mx-1 h-5 w-px bg-slate-200" />
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-slate-600"
              disabled={loading || !selectedJobs.length}
              onClick={() => onBatchExport(selectedJobs)}
            >
              <Download className="h-3.5 w-3.5" />
              导出作业
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-slate-600"
              disabled={loading || !selectedRunnableJobs.length}
              onClick={() => onBatchRun(selectedJobs)}
            >
              <Play className="h-3.5 w-3.5" />
              运行正式版本
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700 disabled:text-slate-300"
              disabled={loading || !selectedRunningJobs.length}
              onClick={() => onBatchCancel(selectedJobs)}
            >
              <Square className="h-3.5 w-3.5" />
              取消
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-slate-600"
              disabled={loading || !selectedRunningJobs.length}
              onClick={() => onBatchSavepoint(selectedJobs)}
            >
              <Camera className="h-3.5 w-3.5" />
              Savepoint
            </Button>
            <div className="mx-1 h-5 w-px bg-slate-200" />
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-slate-500"
              onClick={() => onSelectionModeChange(false)}
            >
              <X className="h-3.5 w-3.5" />
              退出选择
            </Button>
          </div>
        </div>
      ) : null}
      <Modal
        open={showMigrateModal}
        onOpenChange={setShowMigrateModal}
        title="从 StreamPark 迁移/同步作业"
        submitLabel={migrateMutation.isPending ? '迁移中...' : '确认迁移'}
        onSubmit={handleMigrateSubmit}
        disabled={migrateMutation.isPending}
        submitDisabled={migrateMutation.isPending || !migrateJobName.trim() || !migrateClusterId}
        bodyClassName="min-h-[320px]"
      >
        <div className="grid gap-4 py-2">
          <Field
            label="作业名称 (StreamPark)"
            placeholder="请输入 StreamPark 上的作业名称"
            value={migrateJobName}
            onChange={(e) => setMigrateJobName(e.target.value)}
            required
            error={!migrateJobName.trim() ? '请输入 StreamPark 作业名称' : undefined}
          />
          <SelectField
            label="目标 Flink 运行时"
            value={migrateClusterId ? String(migrateClusterId) : ''}
            onValueChange={(val) => setMigrateClusterId(val ? Number(val) : undefined)}
            options={clusterOptions}
            required
            error={!migrateClusterId ? '请选择目标 Flink 运行时' : undefined}
          />
          <p className="text-xs text-slate-400 leading-normal">
            注意：迁移将自动从 StreamPark 中提取该作业的 SQL 内容、主类、依赖配置、并行度、动态参数配置等，并在本系统同步新建或覆盖更新对应作业，引用的变量也会同步复制。
          </p>
        </div>
      </Modal>
    </section>
  );
}
