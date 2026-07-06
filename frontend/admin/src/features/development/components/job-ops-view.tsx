'use client';

import { useMemo, useState } from 'react';
import { BookOpen, Camera, Check, CheckSquare, ChevronDown, Loader2, Pencil, Play, Square, Trash2, X } from 'lucide-react';
import {
  type FlinkJobResponse,
  useListNotificationChannels,
} from '@/shared/api/generated';
import { TableEmpty, TablePagination, TableShell, TableToolbar } from '@/components/data-display/table-shell';
import { useAuthTokenState } from '@/hooks/use-auth-token-state';
import { Badge, Button, Tooltip } from '@/components/ui';
import { getFlinkUiUrl } from '@/features/development/lib/flink-ui';
import { normalizeGroupPath } from '@/features/development/lib/job-groups';
import type { ExtendedFlinkJob } from '@/types/extended';

export type OpsColumnFilterOption = {
  key: string;
  label: string;
};

function jobStatusLabel(status?: string) {
  const labels: Record<string, string> = {
    CREATED: '已创建',
    PENDING: '等待中',
    RUNNING: '运行中',
    FINISHED: '已完成',
    FAILED: '失败',
    ERROR: '异常',
    CANCELED: '已取消',
    CANCELLED: '已取消',
    STOPPED: '已取消',
  };
  return status ? labels[status] ?? '未知状态' : '未知状态';
}

function jobStatusTone(status?: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (status === 'RUNNING') return 'success';
  if (status === 'FINISHED') return 'info';
  if (status === 'CREATED' || status === 'PENDING') return 'warning';
  if (status === 'FAILED' || status === 'ERROR') return 'danger';
  if (status === 'CANCELED' || status === 'CANCELLED' || status === 'STOPPED') return 'neutral';
  return 'neutral';
}

function jobTypeLabel(type?: string) {
  const labels: Record<string, string> = {
    SQL: 'SQL',
    JAR: 'JAR',
    PYTHON: 'Python',
  };
  return type ? labels[type] ?? '其他' : '未分类';
}

function runtimeModeLabel(mode?: string, jobType?: string) {
  if (jobType !== 'SQL') return '-';
  return mode === 'BATCH' ? '批处理' : '流处理';
}

function submitTypeLabel(type?: string) {
  const labels: Record<string, string> = {
    REST: 'REST',
    SQL_GATEWAY: 'SQL Gateway',
    RUNNER: 'Runner',
  };
  return type ? labels[type] ?? '其他' : '未配置';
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
  keyword,
  loading,
  operatingJobIds,
  onBatchCancel,
  onBatchRun,
  onBatchSavepoint,
  onCancel,
  onDelete,
  onEdit,
  onKeywordChange,
  onPageChange,
  onPageSizeChange,
  onRun,
  onSavepoint,
  onStatusFilterChange,
  page,
  pageCount,
  pageSize,
  selectionMode,
  selectedJobIds,
  selectedJobId,
  selectedJobs,
  onSelectedJobIdsChange,
  onSelectionModeChange,
  onTypeFilterChange,
  statusFilterOptions,
  statusFilterValue,
  totalJobs,
  typeFilterOptions,
  typeFilterValue,
}: {
  clusterNameById: Map<number | undefined, string | undefined>;
  clusterAddressById: Map<number | undefined, string | undefined>;
  jobs: ExtendedFlinkJob[];
  keyword: string;
  loading: boolean;
  operatingJobIds: Record<number, 'run' | 'cancel' | 'savepoint' | 'delete' | boolean>;
  onBatchCancel: (jobs: ExtendedFlinkJob[]) => void;
  onBatchRun: (jobs: ExtendedFlinkJob[]) => void;
  onBatchSavepoint: (jobs: ExtendedFlinkJob[]) => void;
  onCancel: (job: FlinkJobResponse) => void;
  onDelete: (job: FlinkJobResponse) => void;
  onEdit: (job: FlinkJobResponse) => void;
  onKeywordChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onRun: (job: FlinkJobResponse) => void;
  onSavepoint: (job: FlinkJobResponse) => void;
  onStatusFilterChange: (value: string) => void;
  page: number;
  pageCount: number;
  pageSize: number;
  selectionMode: boolean;
  selectedJobIds: number[];
  selectedJobId?: number;
  selectedJobs: ExtendedFlinkJob[];
  onSelectedJobIdsChange: (ids: number[]) => void;
  onSelectionModeChange: (enabled: boolean) => void;
  onTypeFilterChange: (value: string) => void;
  statusFilterOptions: OpsColumnFilterOption[];
  statusFilterValue: string;
  totalJobs: number;
  typeFilterOptions: OpsColumnFilterOption[];
  typeFilterValue: string;
}) {
  const hasToken = useAuthTokenState();
  const channels = useListNotificationChannels({ is_pager: 0 }, { query: { enabled: hasToken } });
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
  const selectedRunnableJobs = selectedJobs.filter((job) => job.status !== 'RUNNING');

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
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
        <div>
          <div className="text-sm font-bold text-slate-900">作业运维列表</div>
          <div className="text-xs font-medium text-slate-400">面向巡检、启动停止、保存点和快速编辑</div>
        </div>
      </div>
      <div className={`min-h-0 flex-1 overflow-auto p-4 ${selectionMode ? 'pb-24' : ''}`}>
        <div className="mb-4">
          <TableToolbar
            onSearchChange={onKeywordChange}
            searchPlaceholder="搜索作业名称、目录、状态或类型"
            searchValue={keyword}
          />
        </div>
        <TableShell>
          <table className="w-full min-w-[1020px] border-collapse text-left text-sm">
            <thead className="border-b border-border-subtle bg-slate-50/70 text-xs font-semibold text-slate-500">
              <tr>
                {selectionMode ? (
                  <th className="w-10 px-5 py-3">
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
                <th className="px-5 py-3 font-semibold">作业名称</th>
                <th className="px-5 py-3 font-semibold">目录</th>
                <th className="px-5 py-3 font-semibold">
                  <ColumnFilterHeader
                    activeValue={typeFilterValue}
                    label="类型"
                    onChange={onTypeFilterChange}
                    options={typeFilterOptions}
                  />
                </th>
                <th className="px-5 py-3 font-semibold">模式</th>
                <th className="px-5 py-3 font-semibold">
                  <ColumnFilterHeader
                    activeValue={statusFilterValue}
                    label="状态"
                    onChange={onStatusFilterChange}
                    options={statusFilterOptions}
                  />
                </th>
                <th className="px-5 py-3 font-semibold">运行时</th>
                <th className="px-5 py-3 font-semibold">并行度</th>
                <th className="px-5 py-3 font-semibold">提交方式</th>
                <th className="px-5 py-3 font-semibold">告警</th>
                <th className="px-5 py-3 font-semibold">Flink Job ID</th>
                <th className="px-5 py-3 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle bg-white">
              {jobs.map((job) => {
                const jobId = job.id;
                const isRunningJob = job.status === 'RUNNING';
                const isSelected = jobId === selectedJobId;
                const isOperating = jobId ? Boolean(operatingJobIds[jobId]) : false;
                const currentOperation = jobId ? operatingJobIds[jobId] : undefined;
                return (
                  <tr key={jobId ?? job.jobName} className={isSelected ? 'bg-primary/5' : 'transition-colors hover:bg-slate-50/50'}>
                    {selectionMode ? (
                      <td className="px-5 py-3">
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
                    <td className="max-w-[260px] px-5 py-3">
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
                        {(job as any).docUrl ? (
                          <Tooltip content="查看文档">
                            <a
                              href={(job as any).docUrl}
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
                    </td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-500">{normalizeGroupPath(job.jobGroup) || '未分组'}</td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-600">{jobTypeLabel(job.jobType)}</td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-500">{runtimeModeLabel(job.runtimeMode, job.jobType)}</td>
                    <td className="px-5 py-3">
                      <Badge tone={jobStatusTone(job.status)}>{jobStatusLabel(job.status)}</Badge>
                    </td>
                    <td className="max-w-[180px] px-5 py-3 text-xs font-semibold text-slate-500">
                      <Tooltip content={job.clusterId ? clusterNameById.get(job.clusterId) || `运行时 ${job.clusterId}` : '未绑定'}>
                        <div className="truncate">
                          {job.clusterId ? clusterNameById.get(job.clusterId) || `运行时 ${job.clusterId}` : '未绑定'}
                        </div>
                      </Tooltip>
                    </td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-500">{job.parallelism ?? 1}</td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-500">{submitTypeLabel(job.submitType)}</td>
                    <td className="max-w-[150px] px-5 py-3 text-xs">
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
                    {(() => {
                      const address = job.clusterId ? clusterAddressById.get(job.clusterId) : undefined;
                      if (job.flinkJobId && address) {
                        return (
                          <td className="max-w-[190px] px-5 py-3 font-mono text-xs">
                            <Tooltip content={job.flinkJobId}>
                              <a
                                href={getFlinkUiUrl(address, job)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="block truncate font-semibold text-primary hover:underline"
                              >
                                {job.flinkJobId}
                              </a>
                            </Tooltip>
                          </td>
                        );
                      }
                      return (
                        <td className="max-w-[190px] px-5 py-3 font-mono text-xs text-slate-500">
                          <Tooltip content={job.flinkJobId || '-'}>
                            <div className="truncate">{job.flinkJobId || '-'}</div>
                          </Tooltip>
                        </td>
                      );
                    })()}
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-1.5">
                        <Tooltip content="启动">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0"
                            disabled={loading || isRunningJob || isOperating}
                            aria-label="启动"
                            onClick={() => onRun(job)}
                          >
                            {currentOperation === 'run' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </Tooltip>
                        <Tooltip content="停止">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0"
                            disabled={loading || !isRunningJob || isOperating}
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
                        <Tooltip content="保存点">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0"
                            disabled={loading || !isRunningJob || isOperating}
                            aria-label="保存点"
                            onClick={() => onSavepoint(job)}
                          >
                            {currentOperation === 'savepoint' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Camera className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </Tooltip>
                        <Tooltip content="编辑">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0"
                            disabled={isOperating}
                            aria-label="编辑"
                            onClick={() => onEdit(job)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        </Tooltip>
                        <Tooltip content="删除">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0 text-rose-600 hover:text-rose-700"
                            disabled={loading || isRunningJob || isOperating}
                            aria-label="删除"
                            onClick={() => onDelete(job)}
                          >
                            {currentOperation === 'delete' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </Tooltip>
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
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-slate-600"
              disabled={loading || !selectedRunnableJobs.length}
              onClick={() => onBatchRun(selectedJobs)}
            >
              <Play className="h-3.5 w-3.5" />
              启动
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-slate-600"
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
    </section>
  );
}
