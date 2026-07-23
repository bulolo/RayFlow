'use client';

import { useMemo, useState } from 'react';
import { BookOpen, Camera, Check, CheckSquare, Copy, Download, ExternalLink, Loader2, Pencil, Play, RefreshCw, Rocket, Search, Square, Trash2, X } from 'lucide-react';
import {
  type FlinkJobResponse,
  type FlinkRuntimeResponse,
  useListNotificationChannels,
  useMigrateStreamParkJob,
} from '@/shared/api';
import { TableEmpty, TablePagination, TableShell } from '@/components/data-display/table-shell';
import { ColumnFilterHeader, SortHeader, type ColumnFilterOption } from '@/components/data-display/table-column-controls';
import { useAuthStore } from '@/stores/auth-store';
import { Badge, Button, Tooltip, Modal, Field, SelectField } from '@/components/ui';
import { getFlinkUiUrl } from '@/features/development/lib/flink-ui';
import { isActiveJobStatus, jobStatusLabel, jobStatusTone, jobTypeLabel, runtimeModeLabel } from '@/features/development/lib/job-labels';
import type { ExtendedFlinkJob } from '@/types/extended';
import { isK8sApplicationJob } from '@/features/development/lib/execution-mode';
import { AlertCell, JobTags, K8sOpsSummary, RuntimeModeIcon, RuntimeResourceCell, actionButtonClass, actionTooltip, isLatestK8sImageBuilding, publishActionTooltip, splitJobTags } from '@/features/development/components/job-ops-view-cells';
import type { OpsSortField, OpsSortOrder } from '@/features/development/hooks/use-development-ops-state';
import { formatBackendUtcDateTime } from '@/lib/date';
import { toast } from 'sonner';

export type OpsColumnFilterOption = ColumnFilterOption;

export function JobOpsView({
  clusterNameById,
  clusterAddressById,
  jobs,
  jobNameKeyword,
  loading,
  operatingJobIds,
  onBatchCancel,
  onBatchExport,
  onBatchPublish,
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
  onRecoverRuntime,
  onRefresh,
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
  clusterList = [],
}: {
  clusterList?: FlinkRuntimeResponse[];
  clusterNameById: Map<number | undefined, string | undefined>;
  clusterAddressById: Map<number | undefined, string | undefined>;
  jobs: ExtendedFlinkJob[];
  jobNameKeyword: string;
  loading: boolean;
  operatingJobIds: Record<number, 'run' | 'debug' | 'publish' | 'cancel' | 'savepoint' | 'delete' | 'recover' | boolean>;
  onBatchCancel: (jobs: ExtendedFlinkJob[]) => void;
  onBatchExport: (jobs: ExtendedFlinkJob[]) => void;
  onBatchPublish: (jobs: ExtendedFlinkJob[]) => void;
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
  onRecoverRuntime: (job: FlinkJobResponse) => void;
  onRefresh: () => void;
  onRun: (job: FlinkJobResponse) => void;
  onSavepoint: (job: FlinkJobResponse) => void;
  onSortChange: (field: OpsSortField) => void;
  onStatusFilterChange: (value: string) => void;
  onK8sStatusFilterChange: (value: string) => void;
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
  k8sStatusFilterOptions: OpsColumnFilterOption[];
  k8sStatusFilterValue: string;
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

  const migrateMutation = useMigrateStreamParkJob({
    mutation: {
      onSuccess: (data) => {
        toast.success(`作业 [${data.jobName}] 从 StreamPark 迁移/同步成功！`);
        setShowMigrateModal(false);
        setMigrateJobName('');
        onRefresh();
      },
      onError: (error: unknown) => {
        toast.error(error instanceof Error ? error.message : '迁移作业失败');
      },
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
    migrateMutation.mutate({ data: { jobName: migrateJobName.trim(), clusterId: migrateClusterId } });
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
  const selectedPublishableJobs = selectedJobs.filter((job) => job.id && job.status !== 'RUNNING' && job.publishStatus !== 'PUBLISHED');
  const selectedRunnableJobs = selectedJobs.filter((job) => (
    job.status !== 'RUNNING'
    && job.publishStatus === 'PUBLISHED'
    && (!isK8sApplicationJob(job) || (!isLatestK8sImageBuilding(job) && Boolean(job.applicationImage)))
  ));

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
                <th className="px-5 py-2 font-semibold">
                  <ColumnFilterHeader
                    activeValue={k8sStatusFilterValue}
                    label="K8s 状态"
                    onChange={onK8sStatusFilterChange}
                    options={k8sStatusFilterOptions}
                  />
                </th>
                <th className="px-5 py-2 font-semibold">运行资源</th>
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
                <th className="whitespace-nowrap px-5 py-2 text-center font-semibold">Flink UI</th>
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
                const isK8sApplication = isK8sApplicationJob(job);
                const isK8sImageBuilding = isLatestK8sImageBuilding(job);
                const hasRunnablePublishedVersion = job.publishStatus === 'PUBLISHED' && (!isK8sApplication || (!isK8sImageBuilding && Boolean(job.applicationImage)));
                const canPublish = !loading && !isRunningJob && !isOperating && !isK8sImageBuilding;
                const canRun = !loading && !isRunningJob && !isOperating && hasRunnablePublishedVersion;
                const canStop = !loading && isRunningJob && !isOperating;
                const canSavepoint = !loading && isRunningJob && !isOperating;
                const canEdit = !isOperating;
                const canDelete = !loading && !isRunningJob && !isOperating;
                const actionMenuOpen = Boolean(jobId && actionMenuJobId === jobId);
                const publishDisabledReason = isRunningJob
                  ? '作业正在运行'
                  : isK8sImageBuilding
                    ? '镜像构建中'
                    : '当前正在处理其他操作';
                const runDisabledReason = isRunningJob
                  ? '作业正在运行'
                  : job.publishStatus !== 'PUBLISHED'
                    ? '请先发布版本'
                    : isK8sImageBuilding
                      ? '镜像构建中'
                      : isK8sApplication && !job.applicationImage
                        ? '请等待作业镜像构建完成'
                        : '当前正在处理其他操作';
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
                    <td className="px-5 py-2 text-xs">
                      <AlertCell channelName={job.alertChannelId ? channelMap.get(job.alertChannelId) : undefined} job={job} />
                    </td>
                    <td className="px-5 py-2">
                      <Badge tone={jobStatusTone(job.status)}>{jobStatusLabel(job.status)}</Badge>
                    </td>
                    <td className="whitespace-nowrap px-5 py-2 text-xs font-medium text-slate-500">
                      {formatBackendUtcDateTime(job.updatedAt)}
                    </td>
                    {(() => {
                      const address = job.clusterId ? clusterAddressById.get(job.clusterId) : undefined;
                      const showCurrentFlinkJobId = isActiveJobStatus(job.status) && Boolean(job.flinkJobId);
                      const showFlinkUi = showCurrentFlinkJobId;
                      if (showFlinkUi && job.id && job.flinkJobId) {
                        return (
                          <td className="whitespace-nowrap px-5 py-2 text-center">
                            <Tooltip content={`打开 Flink UI · ${job.flinkJobId}`}>
                              <a
                                href={getFlinkUiUrl(address || '', job)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-primary/20 bg-primary/5 text-primary transition hover:bg-primary/10"
                                aria-label="打开 Flink UI"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            </Tooltip>
                          </td>
                        );
                      }
                      return (
                        <td className="whitespace-nowrap px-5 py-2 text-center text-xs text-slate-400">
                          <Tooltip content={job.flinkJobId && !showCurrentFlinkJobId ? '作业已结束，历史 Flink Job ID 请查看执行记录' : isK8sApplication && job.k8sDeploymentName ? '等待 Flink Job ID 回写后可打开 Flink UI' : '当前没有运行中的 Flink Job'}>
                            <div className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 font-semibold">-</div>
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
                        <Tooltip content={publishActionTooltip(job, canPublish, publishDisabledReason)}>
                          <Button
                            size="sm"
                            variant="ghost"
                            className={`${actionButtonClass(canPublish, publishNeedsAttention ? 'violet' : 'slate')} relative h-7 w-7 p-0 flex items-center justify-center`}
                            disabled={!canPublish}
                            aria-label={isK8sImageBuilding ? '镜像构建中' : '发布'}
                            onClick={() => onPublish(job)}
                          >
                            {publishNeedsAttention && canPublish ? (
                              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white" />
                            ) : null}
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
                            <div className="absolute right-0 top-8 z-30 w-40 rounded-lg border border-slate-200 bg-white p-1.5 text-left shadow-lg">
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
                                disabled={!isK8sApplication || isOperating}
                                onClick={() => {
                                  setActionMenuJobId(null);
                                  onRecoverRuntime(job);
                                }}
                                className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
                                title={!isK8sApplication ? '当前只支持恢复 K8s Application 作业实例' : isOperating ? '当前正在处理其他操作' : '扫描并关联仍在运行的 FlinkDeployment'}
                              >
                                {currentOperation === 'recover' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                                恢复运行实例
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
              className="h-8 px-2.5 text-violet-700 hover:bg-violet-50 hover:text-violet-800 disabled:text-slate-300"
              disabled={loading || !selectedPublishableJobs.length}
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
