'use client';

import { useWorkspaceDataSources, useWorkspaceServerConnections } from '@/shared/api/use-workspace-connections';
import { useSearchParams } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, BookOpen, Camera, Check, CheckSquare, Copy, Download, ExternalLink, GitCompare, Loader2, Pencil, Play, RefreshCw, Rocket, Search, Square, Trash2, X } from 'lucide-react';
import {
  type JobResponse,
  useListBuiltinPlugins,
} from '@/shared/api';
import { useDevelopmentNotificationChannels } from '@/features/development/hooks/use-development-options';
import { TableEmpty, TablePagination, TableShell } from '@/components/data-display/table-shell';
import { ColumnFilterHeader, SortHeader, type ColumnFilterOption } from '@/components/data-display/table-column-controls';
import { useAuthStore } from '@/stores/auth-store';
import { useTenantStore } from '@/stores/tenant-store';
import { Badge, Button, Tooltip } from '@/components/ui';
import { FloatingMenu } from '@/components/ui/floating-menu';
import { dataSourceTypeLabel } from '@/features/resource-center/components/data-source-form';
import { getFlinkUiUrl } from '@/shared/domain/flink-ui';
import { isActiveJobStatus, jobStatusLabel, jobStatusTone, jobTypeLabel } from '@/shared/domain/job-labels';
import { isK8sApplicationJob, isK8sSessionJob } from '@/features/development/lib/execution-mode';
import { AlertCell, JobTags, K8sOpsSummary, RuntimeModeIcon, RuntimeResourceCell, actionButtonClass, actionTooltip, isLatestK8sImageBuilding, splitJobTags } from '@/features/development/components/job-ops-view-cells';
import type { OpsSortField, OpsSortOrder } from '@/features/development/hooks/use-development-ops-state';
import { ACTION_TOOLTIP_CLASS_NAME, publishActionTooltip, publishAttentionTone } from '@/features/development/lib/publish-status';
import { ActionStatusDot } from '@/features/development/components/job-editor-shared';
import { formatBackendUtcDateTime } from '@/lib/date';
import { ProductionComparisonModal } from '@/features/development/components/production-comparison-modal';
import { hasWorkspacePermission, useWorkspacePermissions } from '@/shared/auth/workspace-permissions';

export type OpsColumnFilterOption = ColumnFilterOption;

export function JobOpsView({
  clusterNameById,
  clusterAddressById,
  jobs,
  jobNameKeyword,
  loading,
  operatingJobIds,
  onBatchCancel,
  onBatchDelete,
  onBatchExport,
  onBatchPublish,
  onBatchRun,
  onBatchSavepoint,
  onCancel,
  onCopy,
  onDelete,
  onEdit,
  onForceCancel,
  onJobNameKeywordChange,
  onPageChange,
  onPageSizeChange,
  onPublish,
  onRecoverRuntime,
  onRun,
  onSavepoint,
  onSortChange,
  onStatusFilterChange,
  onK8sStatusFilterChange,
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
  onTargetFilterChange,
  statusFilterOptions,
  statusFilterValue,
  k8sStatusFilterOptions,
  k8sStatusFilterValue,
  tagKeyword,
  totalJobs,
  typeFilterOptions,
  typeFilterValue,
  modeFilterOptions,
  modeFilterValue,
  targetFilterValue,
}: {
  clusterNameById: Map<number | undefined, string | undefined>;
  clusterAddressById: Map<number | undefined, string | undefined>;
  jobs: JobResponse[];
  jobNameKeyword: string;
  loading: boolean;
  operatingJobIds: Record<number, 'run' | 'debug' | 'publish' | 'cancel' | 'savepoint' | 'delete' | 'recover' | boolean>;
  onBatchCancel: (jobs: JobResponse[]) => void;
  onBatchDelete: (jobs: JobResponse[]) => void;
  onBatchExport: (jobs: JobResponse[]) => void;
  onBatchPublish: (jobs: JobResponse[]) => void;
  onBatchRun: (jobs: JobResponse[]) => void;
  onBatchSavepoint: (jobs: JobResponse[]) => void;
  onCancel: (job: JobResponse) => void;
  onCopy: (job: JobResponse) => void;
  onDelete: (job: JobResponse) => void;
  onEdit: (job: JobResponse) => void;
  onForceCancel: (job: JobResponse) => void;
  onJobNameKeywordChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onPublish: (job: JobResponse) => void;
  onRecoverRuntime: (job: JobResponse) => void;
  onRun: (job: JobResponse) => void;
  onSavepoint: (job: JobResponse) => void;
  onSortChange: (field: OpsSortField) => void;
  onStatusFilterChange: (value: string) => void;
  onK8sStatusFilterChange: (value: string) => void;
  onTagKeywordChange: (value: string) => void;
  onUpdateJobTags: (job: JobResponse, tags: string) => Promise<void>;
  page: number;
  pageCount: number;
  pageSize: number;
  selectionMode: boolean;
  sortField: OpsSortField;
  sortOrder: OpsSortOrder;
  selectedJobIds: number[];
  selectedJobId?: number;
  selectedJobs: JobResponse[];
  onSelectedJobIdsChange: (ids: number[]) => void;
  onSelectionModeChange: (enabled: boolean) => void;
  onTypeFilterChange: (value: string) => void;
  onModeFilterChange: (value: string) => void;
  onTargetFilterChange: (value: string) => void;
  statusFilterOptions: OpsColumnFilterOption[];
  statusFilterValue: string;
  k8sStatusFilterOptions: OpsColumnFilterOption[];
  k8sStatusFilterValue: string;
  tagKeyword: string;
  totalJobs: number;
  typeFilterOptions: OpsColumnFilterOption[];
  typeFilterValue: string;
  modeFilterOptions: OpsColumnFilterOption[];
  modeFilterValue: string;
  targetFilterValue: string;
}) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const selectedTenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const workspacePermissions = useWorkspacePermissions();
  const canReadJobs = hasWorkspacePermission(workspacePermissions.data, 'flink-job:read');
  const searchParams = useSearchParams();
  const plugins = useListBuiltinPlugins({
    query: {
      enabled: hasToken,
      queryKey: ['listBuiltinPlugins', selectedTenantSlug ?? 'default'],
    },
  });
  const serverConnections = useWorkspaceServerConnections(hasToken);
  const sources = useWorkspaceDataSources(hasToken && (hasWorkspacePermission(workspacePermissions.data, 'data-source:read') || hasWorkspacePermission(workspacePermissions.data, 'starrocks:read')));
  const serverNameById = useMemo(() => new Map(
    (serverConnections.data ?? []).map((server) => [server.id, server.connectionName]),
  ), [serverConnections.data]);
  const targetFilterOptions = useMemo(() => {
    const options: ColumnFilterOption[] = [{ key: 'all', label: '全部' }];
    clusterNameById.forEach((name, id) => {
      if (id !== undefined && name) options.push({ key: `FLINK:${id}`, label: `Flink · ${name}` });
    });
    serverNameById.forEach((name, id) => {
      if (id !== undefined && name) options.push({ key: `SHELL:${id}`, label: `服务器 · ${name}` });
    });
    (sources.data ?? []).forEach((connection) => {
      if (!connection.id || connection.engine === 'MONGODB') return;
      const group = connection.engine === 'STARROCKS' ? 'STARROCKS' : 'DATA_SOURCE';
      options.push({ key: `${group}:${connection.id}`, label: `${dataSourceTypeLabel(connection.engine)} · ${connection.connectionName}` });
    });
    (targetFilterValue === 'all' ? [] : targetFilterValue.split(',')).forEach((selectedTarget) => {
      if (!options.some((option) => option.key === selectedTarget)) {
        options.push({ key: selectedTarget, label: `运行目标 · ${selectedTarget.split(':')[1]}` });
      }
    });
    return options;
  }, [clusterNameById, serverNameById, sources.data, targetFilterValue]);
  const comparisonInstalled = plugins.data?.some((plugin) => (
    (plugin.pluginKey === 'job-difference-comparison' || plugin.pluginKey === 'rayflow-migration') && plugin.installed
  )) ?? false;
  const [editingTagJobId, setEditingTagJobId] = useState<number | null>(null);
  const [actionMenuJobId, setActionMenuJobId] = useState<number | null>(null);
  const actionMenuTriggerRef = useRef<HTMLElement | null>(null);
  const [tagDraft, setTagDraft] = useState('');
  const [savingTagJobId, setSavingTagJobId] = useState<number | null>(null);
  const [comparisonOpen, setComparisonOpen] = useState(
    searchParams.get('plugin') === 'job-difference-comparison' || searchParams.get('plugin') === 'rayflow-migration',
  );

  const startEditingTags = (job: JobResponse) => {
    if (!job.id) return;
    setEditingTagJobId(job.id);
    setTagDraft(splitJobTags(job.jobTags).join(','));
  };

  const cancelEditingTags = () => {
    if (savingTagJobId !== null) return;
    setEditingTagJobId(null);
    setTagDraft('');
  };

  const saveTags = async (job: JobResponse) => {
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

  const channels = useDevelopmentNotificationChannels(hasToken);
  const channelMap = useMemo(() => {
    const map = new Map<number, string>();
    (channels.data ?? []).forEach((channel) => {
      if (channel.id) {
        map.set(channel.id, channel.name ?? '');
      }
    });
    return map;
  }, [channels.data]);
  const selectedJobIdSet = useMemo(() => new Set(selectedJobIds), [selectedJobIds]);
  const selectableIds = useMemo(
    () => jobs.map((job) => job.id).filter((id): id is number => Boolean(id)),
    [jobs],
  );
  const selectableIdSet = useMemo(() => new Set(selectableIds), [selectableIds]);
  const allCurrentPageSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedJobIdSet.has(id));
  const hasActiveOpsFilters = Boolean(
    jobNameKeyword.trim()
      || tagKeyword.trim()
      || typeFilterValue !== 'all'
      || modeFilterValue !== 'all'
      || statusFilterValue !== 'all'
      || k8sStatusFilterValue !== 'all'
      || targetFilterValue !== 'all',
  );
  const selectedActiveJobs = useMemo(() => selectedJobs.filter((job) => isActiveJobStatus(job.status)), [selectedJobs]);
  const resourceSummary = useMemo(() => {
    const number = (value?: number | string) => {
      if (typeof value === 'number') return value;
      if (!value) return 0;
      const match = String(value).trim().match(/^([\d.]+)\s*([kmgt]i?b?|)$/i);
      if (!match) return 0;
      const amount = Number(match[1]);
      const unit = (match[2] ?? '').toLowerCase();
      const factor = unit.startsWith('g') ? 1024 : unit.startsWith('m') ? 1 : unit.startsWith('k') ? 1 / 1024 : 1024;
      return amount * factor;
    };
    return jobs.reduce((total, job) => {
      const parallelism = Math.max(1, Number(job.parallelism) || 1);
      const slots = Math.max(1, Number(job.taskSlots) || 1);
      const taskManagers = Math.ceil(parallelism / slots);
      const cpu = (value?: number | string) => Number(value) || 0;
      total.jmCpu += cpu(job.jobManagerCpu);
      total.jmMemory += number(job.jobManagerMemory);
      total.tmCpu += cpu(job.taskManagerCpu) * taskManagers;
      total.tmMemory += number(job.taskManagerMemory) * taskManagers;
      total.slots += taskManagers * slots;
      return total;
    }, { jmCpu: 0, jmMemory: 0, tmCpu: 0, tmMemory: 0, slots: 0 });
  }, [jobs]);
  const selectedRunningJobs = useMemo(() => selectedJobs.filter((job) => job.status === 'RUNNING'), [selectedJobs]);
  const selectedPublishTargetJobs = useMemo(
    () => selectedJobs.filter((job) => job.id),
    [selectedJobs],
  );
  const selectedRunnableJobs = useMemo(
    () => selectedJobs.filter((job) => (
      !isActiveJobStatus(job.status)
      && job.publishStatus === 'PUBLISHED'
      && (!isK8sApplicationJob(job) || (!isLatestK8sImageBuilding(job) && Boolean(job.applicationImage)))
    )),
    [selectedJobs],
  );

  function toggleAllCurrentPage(checked: boolean) {
    if (checked) {
      onSelectedJobIdsChange(Array.from(new Set([...selectedJobIds, ...selectableIds])));
      return;
    }
    onSelectedJobIdsChange(selectedJobIds.filter((id) => !selectableIdSet.has(id)));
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
      {canReadJobs ? <ProductionComparisonModal key={selectedTenantSlug ?? 'default'} open={comparisonOpen && comparisonInstalled} syncMode={searchParams.get('plugin') === 'rayflow-migration'} onOpenChange={setComparisonOpen} /> : null}
      <div className="flex h-12 shrink-0 items-center border-b border-slate-200 bg-white px-4">
        <div>
          <div className="text-sm font-bold text-slate-900">作业运维列表</div>
          <div className="text-xs font-medium text-slate-400">面向巡检、发布、运行正式版本、保存点和快速编辑</div>
        </div>
      </div>
      <div className={`min-h-0 flex-1 overflow-auto p-4 ${selectionMode ? 'pb-24' : ''}`}>
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-2">
          <label className="relative w-full max-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={jobNameKeyword}
              onChange={(event) => onJobNameKeywordChange(event.target.value)}
              placeholder="作业名称"
              aria-label="按作业名称筛选"
              className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition duration-150 focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </label>
          <label className="relative w-full max-w-[180px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={tagKeyword}
              onChange={(event) => onTagKeywordChange(event.target.value)}
              placeholder="标签"
              aria-label="按标签筛选"
              className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition duration-150 focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </label>
          {hasActiveOpsFilters ? (
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-xs text-slate-500"
              onClick={() => {
                onJobNameKeywordChange('');
                onTagKeywordChange('');
                onTypeFilterChange('all');
                onModeFilterChange('all');
                onTargetFilterChange('all');
                onStatusFilterChange('all');
                onK8sStatusFilterChange('all');
              }}
            >
              <X className="h-3.5 w-3.5" />清空
            </Button>
          ) : null}
          {comparisonInstalled && canReadJobs ? <Button size="sm" variant="ghost" className="ml-auto h-8" onClick={() => setComparisonOpen(true)}>
            <GitCompare className="h-4 w-4" />差异对比
          </Button> : null}
        </div>
        <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-blue-100 bg-blue-50/70 px-4 py-3 text-xs font-semibold text-slate-600">
          <span className="text-slate-800">资源总使用情况 <span className="font-medium text-slate-400">({jobs.length} 个作业)</span></span>
          <span>JM：CPU <b className="text-slate-900">{resourceSummary.jmCpu.toFixed(2)} C</b> · 内存 <b className="text-slate-900">{(resourceSummary.jmMemory / 1024).toFixed(2)} GiB</b></span>
          <span>TM：CPU <b className="text-slate-900">{resourceSummary.tmCpu.toFixed(2)} C</b> · 内存 <b className="text-slate-900">{(resourceSummary.tmMemory / 1024).toFixed(2)} GiB</b></span>
          <span>总计：CPU <b className="text-slate-900">{(resourceSummary.jmCpu + resourceSummary.tmCpu).toFixed(2)} C</b> · 内存 <b className="text-slate-900">{((resourceSummary.jmMemory + resourceSummary.tmMemory) / 1024).toFixed(2)} GiB</b> · Slots <b className="text-slate-900">{resourceSummary.slots}</b></span>
        </div>
        <TableShell className="min-h-[240px] flex flex-col justify-between">
          <table className="w-full min-w-[1160px] border-collapse text-left text-sm">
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
                <th className="px-5 py-2 font-semibold"><ColumnFilterHeader activeValue={typeFilterValue} label="类型" onChange={onTypeFilterChange} options={typeFilterOptions} /></th>
                <th className="px-5 py-2 font-semibold"><ColumnFilterHeader activeValue={modeFilterValue} label="模式" onChange={onModeFilterChange} options={modeFilterOptions} /></th>
                <th className="w-[220px] min-w-[220px] px-4 py-2 font-semibold"><ColumnFilterHeader activeValue={targetFilterValue} label="运行目标" multiple onChange={onTargetFilterChange} options={targetFilterOptions} /></th>
                <th className="px-5 py-2 font-semibold"><ColumnFilterHeader activeValue={k8sStatusFilterValue} label="K8s 状态" onChange={onK8sStatusFilterChange} options={k8sStatusFilterOptions} /></th>
                <th className="px-5 py-2 font-semibold">运行资源</th>
                <th className="w-[150px] min-w-[150px] max-w-[150px] px-3 py-2 font-semibold">告警</th>
                <th className="px-5 py-2 font-semibold"><ColumnFilterHeader activeValue={statusFilterValue} label="作业状态" onChange={onStatusFilterChange} options={statusFilterOptions} /></th>
                <th className="px-5 py-2 font-semibold">
                  <SortHeader field="updatedAt" label="更新时间 / 更新人" onChange={onSortChange} sortField={sortField} sortOrder={sortOrder} />
                </th>
                <th className="px-5 py-2 font-semibold">最后运行</th>
                <th className="px-5 py-2 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle bg-white">
              {jobs.map((job, index) => {
                const jobId = job.id;
                const isRunningJob = job.status === 'RUNNING';
                const isSubmittingJob = job.status === 'SUBMITTING';
                const isActiveJob = isActiveJobStatus(job.status);
                const isSelected = jobId === selectedJobId;
                const isOperating = jobId ? Boolean(operatingJobIds[jobId]) : false;
                const currentOperation = jobId ? operatingJobIds[jobId] : undefined;
                const isShell = job.jobType === 'SHELL';
                const isFlinkJob = job.jobType === 'SQL' || job.jobType === 'JAR';
                const isFlinkUdf = job.jobType === 'FLINK_UDF';
                const isK8sApplication = isK8sApplicationJob(job);
                const isK8sImageBuilding = isLatestK8sImageBuilding(job);
                const hasRunnablePublishedVersion = job.publishStatus === 'PUBLISHED' && (!isK8sApplication || (!isK8sImageBuilding && Boolean(job.applicationImage)));
                const canPublish = !loading && !isOperating && !isK8sImageBuilding;
                const canRun = !isFlinkUdf && !loading && !isActiveJob && !isOperating && hasRunnablePublishedVersion && (!isShell || Boolean(job.serverConnectionId));
                const canStop = !loading && isActiveJob && !isOperating;
                const canSavepoint = isFlinkJob && !loading && isRunningJob && !isOperating;
                const canEdit = !isOperating;
                const canDelete = !loading && !isActiveJob && !isOperating;
                const canOpenFlinkUi = isRunningJob && Boolean(job.flinkJobId);
                const flinkUiAddress = job.clusterId ? clusterAddressById.get(job.clusterId) : undefined;
                const actionMenuOpen = Boolean(jobId && actionMenuJobId === jobId);
                const publishDisabledReason = isK8sImageBuilding
                    ? '镜像构建中'
                    : '当前正在处理其他操作';
                const runDisabledReason = isFlinkUdf
                  ? 'Flink UDF 不是可运行作业，请在开发编辑器中试运行'
                  : isActiveJob
                  ? isSubmittingJob ? '作业正在提交' : '作业正在运行'
                  : job.publishStatus !== 'PUBLISHED'
                    ? '请先发布版本'
                    : isK8sImageBuilding
                      ? '镜像构建中'
                      : isK8sApplication && !job.applicationImage
                        ? '请等待作业镜像构建完成'
                        : '当前正在处理其他操作';
                const publishStatusDot = publishAttentionTone(job);
                return (
                  <tr key={`${jobId ?? 'new'}:${job.jobType ?? 'unknown'}:${job.jobName ?? ''}:${index}`} className={isSelected ? 'bg-primary/5' : 'transition-colors hover:bg-slate-50/50'}>
                    {selectionMode ? (
                      <td className="px-5 py-2">
                        {jobId ? (
                          <input
                            aria-label={`选择作业 ${job.jobName ?? jobId}`}
                            type="checkbox"
                            className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/20"
                            checked={selectedJobIdSet.has(jobId)}
                            onChange={(event) => toggleJob(jobId, event.target.checked)}
                          />
                        ) : null}
                      </td>
                    ) : null}
                    <td className="max-w-[300px] px-5 py-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Tooltip content={`作业 ID: ${jobId ?? '-'}`}>
                          <span className="shrink-0 whitespace-nowrap rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold leading-4 text-slate-500 ring-1 ring-slate-200">
                            ID {jobId ?? '-'}
                          </span>
                        </Tooltip>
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
                        <RuntimeModeIcon jobType={job.jobType} mode={job.runtimeMode} />
                      ) : (
                        <span>-</span>
                      )}
                    </td>
                    <td className="max-w-[180px] px-5 py-2 text-xs font-semibold text-slate-500">
                      <Tooltip content={isShell ? (job.serverConnectionId ? serverNameById.get(job.serverConnectionId) || `服务器 ${job.serverConnectionId}` : '未绑定服务器') : job.jobType === 'STARROCKS_SQL' ? `数据库连接 ${job.dataSourceConnectionId ?? job.starrocksConnectionId ?? '-'}` : job.clusterId ? clusterNameById.get(job.clusterId) || `Flink 运行时 ${job.clusterId}` : '未绑定'}>
                        <div className="truncate">
                          {isShell ? (job.serverConnectionId ? serverNameById.get(job.serverConnectionId) || `服务器 ${job.serverConnectionId}` : '未绑定服务器') : job.jobType === 'STARROCKS_SQL' ? `连接 ${job.dataSourceConnectionId ?? job.starrocksConnectionId ?? '-'}` : job.clusterId ? clusterNameById.get(job.clusterId) || `Flink 运行时 ${job.clusterId}` : '未绑定运行时'}
                        </div>
                      </Tooltip>
                    </td>
                    <td className="px-5 py-2">
                      {!isFlinkJob ? <span className="text-xs text-slate-400">-</span> : <K8sOpsSummary job={job} />}
                    </td>
                    <td className="px-5 py-2">
                      {!isFlinkJob ? <span className="text-xs text-slate-400">-</span> : <RuntimeResourceCell job={job} />}
                    </td>
                    <td className="w-[150px] min-w-[150px] max-w-[150px] px-3 py-2 text-xs">
                      <AlertCell channelName={job.alertChannelId ? channelMap.get(job.alertChannelId) : undefined} job={job} />
                    </td>
                    <td className="px-5 py-2">
                      <div className="flex items-center gap-1.5">
                        <Badge tone={jobStatusTone(job.status)}>{jobStatusLabel(job.status)}</Badge>
                        {canOpenFlinkUi ? (
                          <Tooltip content={`打开 Flink UI · ${job.flinkJobId}`}>
                            <a
                              href={getFlinkUiUrl(flinkUiAddress || '', job)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-primary/20 bg-primary/5 text-primary transition hover:bg-primary/10"
                              aria-label="打开 Flink UI"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </Tooltip>
                        ) : null}
                      </div>
                    </td>
                    <td className="max-w-[190px] px-5 py-2 text-xs font-medium text-slate-500">
                      <Tooltip content={`${formatBackendUtcDateTime(job.updatedAt)} · ${job.updaterName || (job.updatedBy ? `用户 #${job.updatedBy}` : '未知')}`}>
                        <div className="truncate">{formatBackendUtcDateTime(job.updatedAt)}</div>
                        <div className="mt-0.5 truncate text-[11px] text-slate-400">更新人：{job.updaterName || (job.updatedBy ? `用户 #${job.updatedBy}` : '-')}</div>
                      </Tooltip>
                    </td>
                    <td className="max-w-[190px] px-5 py-2 text-xs font-medium text-slate-500">
                      <Tooltip content={`${formatBackendUtcDateTime(job.lastRunTime)} · ${job.lastRunName || '未知'}`}>
                        <div className="truncate">{formatBackendUtcDateTime(job.lastRunTime)}</div>
                        {job.lastRunTime ? <div className="mt-0.5 truncate text-[11px] text-slate-400">运行人：{job.lastRunName || '-'}</div> : null}
                      </Tooltip>
                    </td>
                    <td className="px-5 py-2">
                      <div className="flex justify-end gap-1.5">
                        <Tooltip
                          content={publishActionTooltip(job, canPublish, publishDisabledReason)}
                          tooltipClassName={ACTION_TOOLTIP_CLASS_NAME}
                        >
                          <Button
                            size="sm"
                            variant="ghost"
                            className={`${actionButtonClass(canPublish, publishStatusDot ? 'violet' : 'slate')} relative h-7 w-7 p-0 flex items-center justify-center`}
                            disabled={!canPublish}
                            aria-label={isK8sImageBuilding ? '镜像构建中' : '发布'}
                            onClick={() => onPublish(job)}
                          >
                            <ActionStatusDot tone={canPublish ? publishStatusDot : undefined} />
                            {currentOperation === 'publish' || isK8sImageBuilding ? (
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
                        <div className="relative">
                          <Tooltip asChild content="更多操作"><button
                            type="button"
                            className="inline-flex h-7 min-w-9 items-center justify-center rounded-md border border-slate-300 bg-white px-2 text-base font-black leading-none text-slate-700 shadow-sm transition hover:bg-slate-100 hover:text-slate-950"
                            aria-label="更多操作"
                            aria-expanded={actionMenuOpen}

                            onClick={(event) => {
                              actionMenuTriggerRef.current = event.currentTarget;
                              setActionMenuJobId(actionMenuOpen ? null : jobId ?? null);
                            }}
                          >
                            ⋮
                          </button></Tooltip>
                          <FloatingMenu
                            align="end"
                            className="p-1.5 text-left"
                            onClose={() => setActionMenuJobId(null)}
                            open={actionMenuOpen}
                            triggerRef={actionMenuTriggerRef}
                            width={160}
                          >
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
                              <Tooltip
                                asChild
                                content="导出当前已保存的作业定义；不含运行状态、发布版本、镜像、保存点、执行记录和日志"
                                tooltipClassName={ACTION_TOOLTIP_CLASS_NAME}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionMenuJobId(null);
                                    onBatchExport([job]);
                                  }}
                                  className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  导出定义
                                </button>
                              </Tooltip>
                              <Tooltip asChild content={actionTooltip('停止', canStop, isActiveJob ? '当前正在处理其他操作' : '作业未运行')}><button
                                type="button"
                                disabled={!canStop}
                                onClick={() => {
                                  setActionMenuJobId(null);
                                  onCancel(job);
                                }}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                              >
                                {currentOperation === 'cancel' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3.5 w-3.5" />}
                                停止
                              </button></Tooltip>
                              <Tooltip asChild content={!canSavepoint ? (isRunningJob ? '当前正在处理其他操作' : '作业未运行，不能触发保存点') : undefined}><button
                                type="button"
                                disabled={!canSavepoint}
                                onClick={() => {
                                  setActionMenuJobId(null);
                                  onSavepoint(job);
                                }}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"

                              >
                                {currentOperation === 'savepoint' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                                保存点
                              </button></Tooltip>
                                <Tooltip asChild content={!isK8sApplication && !isK8sSessionJob(job) ? '仅支持 K8s Application / Session 作业' : isOperating ? '当前正在处理其他操作' : isK8sApplication ? '扫描并关联仍在运行的 FlinkDeployment' : '输入 Flink Job ID 并校验后重新绑定'}><button
                                type="button"
                                disabled={(!isK8sApplication && !isK8sSessionJob(job)) || isOperating}
                                onClick={() => {
                                  setActionMenuJobId(null);
                                  onRecoverRuntime(job);
                                }}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"

                              >
                                {currentOperation === 'recover' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                                恢复运行实例
                              </button></Tooltip>
                              <Tooltip asChild content={!isActiveJob ? '作业未运行，不需要强制停止' : isOperating ? '当前正在处理其他操作' : '远端 Flink 任务已不存在时，仅清理 RayFlow 本地运行状态'}><button
                                type="button"
                                disabled={!isActiveJob || isOperating}
                                onClick={() => {
                                  setActionMenuJobId(null);
                                  onForceCancel(job);
                                }}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                              >
                                {currentOperation === 'cancel' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                                强制停止
                              </button></Tooltip>
                              <Tooltip asChild content={!canDelete ? (isActiveJob ? '作业正在提交或运行，不能删除' : '当前正在处理其他操作') : undefined}><button
                                type="button"
                                disabled={!canDelete}
                                onClick={() => {
                                  setActionMenuJobId(null);
                                  onDelete(job);
                                }}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"

                              >
                                {currentOperation === 'delete' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                                删除
                              </button></Tooltip>
                          </FloatingMenu>
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!jobs.length ? (
                <TableEmpty colSpan={selectionMode ? 12 : 11} message="当前筛选暂无作业，可调整表头筛选或搜索条件" />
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
            <Tooltip content="批量导出当前已保存的作业定义；导入目标环境后会创建新草稿，需重新发布上线" tooltipClassName={ACTION_TOOLTIP_CLASS_NAME}>
              <Button
                size="sm"
                variant="ghost"
                className="h-8 px-2.5 text-slate-600"
                disabled={loading || !selectedJobs.length}
                onClick={() => onBatchExport(selectedJobs)}
              >
                <Download className="h-3.5 w-3.5" />
                导出定义
              </Button>
            </Tooltip>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-violet-700 hover:bg-violet-50 hover:text-violet-800 disabled:text-slate-300"
              disabled={loading || !selectedPublishTargetJobs.length}
              onClick={() => onBatchPublish(selectedJobs)}
            >
              <Rocket className="h-3.5 w-3.5" />
              发布版本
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
              disabled={loading || !selectedActiveJobs.length}
              onClick={() => onBatchCancel(selectedJobs)}
            >
              <Square className="h-3.5 w-3.5" />
              取消
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700 disabled:text-slate-300"
              disabled={loading || !selectedJobs.length}
              onClick={() => onBatchDelete(selectedJobs)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              删除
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
    </section>
  );
}
