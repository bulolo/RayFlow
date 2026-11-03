'use client';

import {
  ColumnFilterHeader,
  SortHeader,
  type ColumnFilterOption,
  type SortOrder,
} from '@/components/data-display/table-column-controls';
import { TablePagination } from '@/components/data-display/table-shell';
import { Button, Modal, Tooltip } from '@/components/ui';
import { FloatingMenu } from '@/components/ui/floating-menu';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { DeploymentJobImportButton } from './deployment-job-import-button';
import {
  deployableConnectors,
  deploymentsForConnector,
  uninstallableDeploymentsForConnector,
} from '@/features/resource-center/lib/debezium-connectors';
import type {
  DebeziumCdcDetailRow,
  DebeziumCdcJob,
  DebeziumConnector,
} from '@/features/resource-center/types/debezium-connectors';
import { formatDateTime } from '@/shared/domain/resource-format';
import { Activity, Download, ListTree, MoreHorizontal, Pencil, RefreshCw, Rocket, Search, Trash2, Unplug } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  CdcStatusBadge,
  ConnectorLogo,
  DebeziumDeploymentStatusFilter,
  DebeziumJobMenuButton,
  DebeziumJobSortField,
  DebeziumJobStatusBadge,
  DebeziumJobStatusFilter,
  DeploymentStatusBadge,
  DeploymentSummary,
  EmptyRow,
  InfoTile,
  RemoteStateBadge,
  SourceTargetSummary,
  TopicConfigSummary,
  cdcStatusLabel,
  connectorClassDisplayName,
} from './debezium-display';

export const debeziumJobStatusFilterOptions: Array<ColumnFilterOption<DebeziumJobStatusFilter>> = [
  { key: 'all', label: '全部状态' },
  { key: 'ACTIVE', label: '启用' },
  { key: 'INACTIVE', label: '停用' },
];

export const debeziumDeploymentStatusFilterOptions: Array<
  ColumnFilterOption<DebeziumDeploymentStatusFilter>
> = [
  { key: 'all', label: '全部部署' },
  { key: 'DEPLOYED', label: '已部署' },
  { key: 'FAILED', label: '部署失败' },
  { key: 'UNINSTALLED', label: '已卸载' },
  { key: 'NONE', label: '未部署' },
];

export function DebeziumDeploymentJobsPanel({
  onImportJob,
  onExportJob,
  refreshing,
  onRefresh,
  connector,
  connectorRows,
  failedDeploymentCount,
  jobKeyword,
  jobPage,
  jobPageCount,
  jobPageSize,
  jobStatusFilter,
  jobSortField,
  jobSortOrder,
  jobTotal,
  deploymentStatusFilter,
  jobs,
  onCreateJob,
  onDeleteJob,
  onDeployJob,
  onEditJob,
  onJobCdcCheck,
  onJobKeywordChange,
  onJobPageChange,
  onJobPageSizeChange,
  onJobStatusFilterChange,
  onJobSortChange,
  onDeploymentStatusFilterChange,
  onJobStatusSync,
  onSyncAllJobs,
  onSyncAllJobSourceCdc,
  onUninstallJob,
  onViewCdcDetail,
  onViewDeploymentJob,
  saving,
}: {
  onImportJob: (contents: string) => void;
  onExportJob: (job: DebeziumCdcJob) => void;
  refreshing: boolean;
  onRefresh: () => void;
  connector: DebeziumConnector | null;
  connectorRows: DebeziumConnector[];
  failedDeploymentCount: number;
  jobKeyword: string;
  jobPage: number;
  jobPageCount: number;
  jobPageSize: number;
  jobStatusFilter: DebeziumJobStatusFilter;
  jobSortField: DebeziumJobSortField;
  jobSortOrder: SortOrder;
  jobTotal: number;
  deploymentStatusFilter: DebeziumDeploymentStatusFilter;
  jobs: DebeziumCdcJob[];
  onCreateJob: () => void;
  onDeleteJob: (job: DebeziumCdcJob) => void;
  onDeployJob: (job: DebeziumCdcJob) => void;
  onEditJob: (job: DebeziumCdcJob) => void;
  onJobCdcCheck: (job: DebeziumCdcJob) => void;
  onJobKeywordChange: (value: string) => void;
  onJobPageChange: (page: number) => void;
  onJobPageSizeChange: (size: number) => void;
  onJobStatusFilterChange: (value: DebeziumJobStatusFilter) => void;
  onJobSortChange: (field: DebeziumJobSortField) => void;
  onDeploymentStatusFilterChange: (value: DebeziumDeploymentStatusFilter) => void;
  onJobStatusSync: (job: DebeziumCdcJob) => void;
  onSyncAllJobs: () => void;
  onSyncAllJobSourceCdc: () => void;
  onUninstallJob: (job: DebeziumCdcJob) => void;
  onViewCdcDetail: (job: DebeziumCdcJob) => void;
  onViewDeploymentJob: (job: DebeziumCdcJob) => void;
  saving: boolean;
}) {
  const connectorId = connector?.id;
  const visibleJobs = jobs;
  const [actionMenuJobId, setActionMenuJobId] = useState<number | null>(null);
  const actionMenuTriggerRef = useRef<HTMLElement | null>(null);

  return (
    <div className="min-w-0 bg-white">
      <div className="flex flex-col gap-3 border-b border-border-subtle p-4 md:flex-row md:items-center md:justify-between">
        <div className="relative max-w-sm flex-1">
          <DebouncedJobSearchInput onChange={onJobKeywordChange} value={jobKeyword} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-400">本页异常 {failedDeploymentCount}</span>
          <Button size="sm" disabled={refreshing} onClick={onRefresh}>
            <RefreshCw className={`mr-1 h-3.5 w-3.5${refreshing ? ' animate-spin' : ''}`} />
            {refreshing ? '加载中…' : '刷新作业'}
          </Button>
          <Button
            size="sm"
            disabled={saving || !connectorRows.length || !jobs.length}
            onClick={onSyncAllJobs}
          >
            <RefreshCw className="mr-1 h-3.5 w-3.5" />
            一键同步状态
          </Button>
          <Button size="sm" disabled={saving || !jobs.length} onClick={onSyncAllJobSourceCdc}>
            <Activity className="mr-1 h-3.5 w-3.5" />
            源表 CDC 检测
          </Button>
          <DeploymentJobImportButton disabled={saving} onImport={onImportJob} />
          <Button size="sm" variant="primary" onClick={onCreateJob}>
            添加部署作业
          </Button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[1560px]">
          <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1.05fr)_minmax(0,1.2fr)_minmax(7.5rem,0.8fr)_4.75rem_5.75rem_10rem_10rem_7.5rem] items-center gap-3 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
            <SortHeader
              field="jobName"
              label="作业名称"
              onChange={onJobSortChange}
              sortField={jobSortField}
              sortOrder={jobSortOrder}
            />
            <span>源 / 目标</span>
            <span>Topic 策略</span>
            <ColumnFilterHeader
              activeValue={deploymentStatusFilter}
              label="当前连接部署"
              onChange={onDeploymentStatusFilterChange}
              options={debeziumDeploymentStatusFilterOptions}
            />
            <span>源表 CDC</span>
            <ColumnFilterHeader
              activeValue={jobStatusFilter}
              label="作业状态"
              onChange={onJobStatusFilterChange}
              options={debeziumJobStatusFilterOptions}
            />
            <span>创建人 / 创建时间</span>
            <span>更新人 / 更新时间</span>
            <SortHeader
              field="updatedAt"
              label="更新时间"
              onChange={onJobSortChange}
              sortField={jobSortField}
              sortOrder={jobSortOrder}
            />
            <span className="text-right">操作</span>
          </div>
          {visibleJobs.length ? (
            visibleJobs.map((row) => {
              const deployments = deploymentsForConnector(row, connectorId);
              const hasUninstallableDeployment =
                uninstallableDeploymentsForConnector(row, connectorId).length > 0;
              const hasDeployableConnector = connectorId
                ? deployableConnectors(row, connectorRows).some((item) => item.id === connectorId)
                : deployableConnectors(row, connectorRows).length > 0;
              const deployDisabledReason =
                row.status === 'INACTIVE'
                  ? '作业已停用'
                  : hasDeployableConnector
                    ? '部署到当前连接器'
                    : '已部署到当前连接器';
              return (
                <div
                  key={row.id}
                  className="grid cursor-pointer grid-cols-[minmax(0,1.35fr)_minmax(0,1.05fr)_minmax(0,1.2fr)_minmax(7.5rem,0.8fr)_4.75rem_5.75rem_10rem_10rem_7.5rem] items-center gap-3 border-b border-border-subtle px-5 py-2.5 last:border-b-0 text-sm transition hover:bg-slate-50"
                  onClick={() => onEditJob(row)}
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <ConnectorLogo connectorClass={row.connectorClass} />
                    <div className="min-w-0">
                      <Tooltip asChild content={row.jobName}>
                        <div className="truncate font-bold text-slate-900">{row.jobName}</div>
                      </Tooltip>
                      {row.description ? (
                        <Tooltip asChild content={row.description}>
                          <div className="mt-1 truncate text-xs font-medium text-slate-400">
                            {row.description}
                          </div>
                        </Tooltip>
                      ) : null}
                    </div>
                  </div>
                  <SourceTargetSummary config={row.config} />
                  <TopicConfigSummary config={row.config} />
                  <DeploymentSummary deployments={deployments} />
                  <Tooltip
                    asChild
                    content={row.cdcCheckedAt ? `检测时间：${formatDateTime(row.cdcCheckedAt)}` : undefined}
                  >
                    <button
                      type="button"
                      disabled={!row.cdcDetail}
                      onClick={(event) => {
                        event.stopPropagation();
                        onViewCdcDetail(row);
                      }}
                      className="w-fit bg-transparent p-0 text-left disabled:cursor-default"
                    >
                      <CdcStatusBadge status={row.cdcStatus} />
                    </button>
                  </Tooltip>
                  <DebeziumJobStatusBadge status={row.status} />
                  <div className="min-w-0">
                    <Tooltip asChild content={row.creatorName}>
                      <div className="truncate text-xs font-medium text-slate-600">{row.creatorName || '-'}</div>
                    </Tooltip>
                    <Tooltip asChild content={formatDateTime(row.createdAt)}>
                      <div className="truncate text-xs text-slate-500">{formatDateTime(row.createdAt)}</div>
                    </Tooltip>
                  </div>
                  <div className="min-w-0">
                    <Tooltip asChild content={row.updaterName}>
                      <div className="truncate text-xs font-medium text-slate-600">{row.updaterName || '-'}</div>
                    </Tooltip>
                    <Tooltip asChild content={formatDateTime(row.updatedAt)}>
                      <div className="truncate text-xs text-slate-500">{formatDateTime(row.updatedAt)}</div>
                    </Tooltip>
                  </div>
                  <span className="flex justify-end gap-2" onClick={(event) => event.stopPropagation()}>
                    <ResourceActionButton
                      disabled={saving || row.status === 'INACTIVE' || !hasDeployableConnector}
                      label={deployDisabledReason}
                      onClick={() => onDeployJob(row)}
                    >
                      <Rocket className="h-3.5 w-3.5" />
                    </ResourceActionButton>
                    <ResourceActionButton disabled={saving} label="编辑" onClick={() => onEditJob(row)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </ResourceActionButton>
                    <div className="relative">
                      <ResourceActionButton
                        label="更多操作"
                        onClick={(event) => {
                          actionMenuTriggerRef.current = event.currentTarget;
                          setActionMenuJobId(actionMenuJobId === row.id ? null : (row.id ?? null));
                        }}
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                      <FloatingMenu
                        align="end"
                        className="overflow-hidden py-1 text-left"
                        onClose={() => setActionMenuJobId(null)}
                        open={actionMenuJobId === row.id}
                        triggerRef={actionMenuTriggerRef}
                        width={176}
                      >
                        <DebeziumJobMenuButton
                          disabled={saving || !hasUninstallableDeployment}
                          icon={<Unplug className="h-3.5 w-3.5" />}
                          label="从当前连接器卸载"
                          onClick={() => { setActionMenuJobId(null); onUninstallJob(row); }}
                        />
                        <DebeziumJobMenuButton
                          disabled={!row.deployments?.length}
                          icon={<ListTree className="h-3.5 w-3.5" />}
                          label="部署详情"
                          onClick={() => { setActionMenuJobId(null); onViewDeploymentJob(row); }}
                        />
                        <DebeziumJobMenuButton
                          icon={<Download className="h-3.5 w-3.5" />}
                          label="导出作业"
                          onClick={() => {
                            setActionMenuJobId(null);
                            onExportJob(row);
                          }}
                        />
                        <DebeziumJobMenuButton
                          disabled={saving || !row.id}
                          icon={<Activity className="h-3.5 w-3.5" />}
                          label="源表 CDC 检测"
                          onClick={() => {
                            setActionMenuJobId(null);
                            onJobCdcCheck(row);
                          }}
                        />
                        <DebeziumJobMenuButton
                          disabled={saving || !connectorRows.length}
                          icon={<RefreshCw className="h-3.5 w-3.5" />}
                          label="同步部署状态"
                          onClick={() => {
                            setActionMenuJobId(null);
                            onJobStatusSync(row);
                          }}
                        />
                        <DebeziumJobMenuButton
                          danger
                          icon={<Trash2 className="h-3.5 w-3.5" />}
                          label="删除"
                          onClick={() => {
                            setActionMenuJobId(null);
                            onDeleteJob(row);
                          }}
                        />
                      </FloatingMenu>
                    </div>
                  </span>
                </div>
              );
            })
          ) : (
            <EmptyRow
              message={
                jobTotal === 0 && !jobKeyword.trim() ? '暂无部署作业，请先添加配置。' : '没有匹配的部署作业'
              }
            />
          )}
        </div>
      </div>
      <TablePagination
        disabled={saving}
        end={Math.min(jobPage * jobPageSize, jobTotal)}
        onPageChange={onJobPageChange}
        onPageSizeChange={onJobPageSizeChange}
        page={jobPage}
        pageCount={jobPageCount}
        pageSize={jobPageSize}
        start={jobTotal === 0 ? 0 : (jobPage - 1) * jobPageSize + 1}
        total={jobTotal}
      />
    </div>
  );
}

export function DeploymentDetailsModal({
  job,
  onClose,
}: {
  job: DebeziumCdcJob | null;
  onClose: () => void;
}) {
  const deployments = job?.deployments ?? [];

  return (
    <Modal
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={Boolean(job)}
      showSubmit={false}
      size="wide"
      title={`部署详情${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      {!deployments.length ? (
        <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">
          该部署作业还没有部署记录。
        </div>
      ) : (
        <div className="grid gap-3">
          {deployments.map((deployment) => (
            <div
              key={deployment.id ?? `${deployment.connectorId}-${deployment.remoteName}`}
              className="rounded-xl border border-border-subtle bg-white p-4 shadow-sm"
            >
              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0">
                  <div className="break-words text-sm font-bold text-slate-900">
                    {deployment.connectorName ?? '未知服务'}
                  </div>
                  <div className="mt-1 break-all text-xs font-semibold text-slate-500">
                    {deployment.connectUrl ?? '-'}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <DeploymentStatusBadge status={deployment.deploymentStatus} />
                  {deployment.remoteState ? <RemoteStateBadge state={deployment.remoteState} /> : null}
                </div>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                <InfoTile label="远端名称" value={deployment.remoteName ?? '-'} />
                <InfoTile label="部署时间" value={formatDateTime(deployment.deployedAt)} />
                <InfoTile label="更新时间" value={formatDateTime(deployment.updatedAt)} />
              </div>
              {deployment.lastError ? (
                <div className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs font-semibold leading-5 text-red-700">
                  {deployment.lastError}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function SourceCdcDetailsModal({ job, onClose }: { job: DebeziumCdcJob | null; onClose: () => void }) {
  const detail = normalizeCdcDetail(job?.cdcDetail);

  return (
    <Modal
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={Boolean(job)}
      showSubmit={false}
      size="wide"
      title={`SQL Server 源表 CDC 状态${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      <div className="grid gap-3">
        <div className="grid gap-3 md:grid-cols-3">
          <InfoTile label="检测状态" value={cdcStatusLabel(job?.cdcStatus)} />
          <InfoTile label="检测时间" value={formatDateTime(job?.cdcCheckedAt)} />
          <InfoTile label="连接器类型" value={connectorClassDisplayName(job?.connectorClass)} />
        </div>
        {!detail.length ? (
          <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">
            该部署作业还没有 CDC 检测明细。
          </div>
        ) : detail[0]?.error ? (
          <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
            {detail[0].error}
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-border-subtle">
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
              <span>Schema</span>
              <span>源表</span>
              <span>CDC 状态</span>
            </div>
            {detail.map((row, index) => (
              <div
                key={`${row.schema ?? '-'}-${row.table ?? '-'}-${index}`}
                className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem] items-center gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0"
              >
                <span className="min-w-0 break-words font-semibold text-slate-700">{row.schema ?? '-'}</span>
                <span className="min-w-0 break-words text-slate-600">{row.table ?? '-'}</span>
                <span className={row.cdc ? 'font-bold text-emerald-600' : 'font-bold text-red-600'}>
                  {row.cdc ? '已开启' : '未开启'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

function DebouncedJobSearchInput({ onChange, value }: { onChange: (value: string) => void; value: string }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);

  useEffect(() => {
    if (document.activeElement !== inputRef.current && inputRef.current && inputRef.current.value !== value) {
      inputRef.current.value = value;
    }
  }, [value]);

  function restoreFocus() {
    const input = document.querySelector<HTMLInputElement>('[data-debezium-job-search="true"]');
    if (!input) return;
    input.focus({ preventScroll: true });
    const cursor = input.value.length;
    input.setSelectionRange(cursor, cursor);
  }

  return (
    <div className="relative max-w-sm">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        ref={inputRef}
        data-debezium-job-search="true"
        defaultValue={value}
        autoComplete="off"
        placeholder="搜索部署作业、描述或连接器类型"
        className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
        onChange={(event) => {
          if (timerRef.current !== null) window.clearTimeout(timerRef.current);
          const nextValue = event.currentTarget.value;
          timerRef.current = window.setTimeout(() => {
            onChange(nextValue);
            window.setTimeout(restoreFocus, 0);
            window.setTimeout(restoreFocus, 120);
          }, 250);
        }}
      />
    </div>
  );
}

function normalizeCdcDetail(detail: DebeziumCdcJob['cdcDetail']): DebeziumCdcDetailRow[] {
  if (!detail) return [];
  if (Array.isArray(detail)) return detail as DebeziumCdcDetailRow[];
  return [detail as DebeziumCdcDetailRow];
}
