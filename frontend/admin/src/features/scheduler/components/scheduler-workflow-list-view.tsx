'use client';

import { Tooltip } from '@/components/ui';
import { useMemo } from 'react';
import { AlertCircle, Download, Upload, Copy, CalendarClock, GitBranch, LockKeyhole, Play, Plus, RefreshCw, Sliders, Terminal, Trash2, Waypoints, X } from 'lucide-react';
import { Button, Badge } from '@/components/ui';
import { TableEmpty, TablePagination, TableShell, TableToolbar } from '@/components/data-display/table-shell';
import { ColumnFilterHeader, SortHeader, type ColumnFilterOption } from '@/components/data-display/table-column-controls';
import { executionStatusTone, schedulerStatusLabel } from '@/features/scheduler/status';
import type {
  Workflow,
  WorkflowAlertFilter,
  WorkflowExecutionFilter,
  WorkflowSortField,
  WorkflowSortOrder,
  WorkflowStatusFilter,
} from '@/features/scheduler/types';
import { WORKFLOW_ALERT_EVENTS } from '@/features/scheduler/types';

const workflowSkeletonRows = Array.from({ length: 7 });

function workflowAlertRuleLabel(rule?: string) {
  const selected = new Set((rule ?? '').split(',').map((item) => item.trim()).filter(Boolean));
  const labels = WORKFLOW_ALERT_EVENTS.filter((event) => selected.has(event.key)).map((event) => event.label);
  return labels.length ? labels.join('、') : '未启用';
}

function workflowScheduleBadge(workflow: Workflow) {
  if (!workflow.cron.trim()) {
    return { label: '手动运行', dotClassName: 'bg-slate-300' };
  }
  return workflow.status === 'ACTIVE'
    ? { label: '定时启用', dotClassName: 'bg-emerald-500' }
    : { label: '定时暂停', dotClassName: 'bg-slate-300' };
}

export function WorkflowListView({
  alertFilter,
  channelsList,
  executionFilter,
  onCreate,
  onCopy,
  onImport,
  onExport,
  onDelete,
  onDesignerOpen,
  onLogsOpen,
  loading,
  onAlertFilterChange,
  onClearFilters,
  onExecutionFilterChange,
  onPageChange,
  onCancelRun,
  onRun,
  onRefresh,
  onOpenPlatformSettings,
  onScheduleOpen,
  runningWorkflowId,
  refreshing,
  onSearchChange,
  onSortChange,
  onStatusFilterChange,
  onToggleStatus,
  page,
  pageCount,
  pageSize,
  rows,
  searchValue,
  setPageSize,
  sortField,
  sortOrder,
  statusFilter,
  total,
  workflowsError,
  workflowsLicenseError,
}: {
  alertFilter: WorkflowAlertFilter;
  channelsList: Array<{ id?: number; name?: string }>;
  executionFilter: WorkflowExecutionFilter;
  onCreate: () => void;
  onCopy: (workflow: Workflow) => void;
  onImport: () => void;
  onExport: (workflow: Workflow) => void;
  onDelete: (workflow: Workflow) => void;
  onDesignerOpen: (workflow: Workflow) => void;
  onLogsOpen: (workflow: Workflow) => void;
  loading: boolean;
  onAlertFilterChange: (value: WorkflowAlertFilter) => void;
  onClearFilters: () => void;
  onExecutionFilterChange: (value: WorkflowExecutionFilter) => void;
  onPageChange: (page: number) => void;
  onCancelRun: (workflow: Workflow) => void;
  onRun: (workflow: Workflow) => void;
  onRefresh: () => void;
  onOpenPlatformSettings: () => void;
  onScheduleOpen: (workflow: Workflow) => void;
  runningWorkflowId: number | null;
  refreshing: boolean;
  onSearchChange: (value: string) => void;
  onSortChange: (field: WorkflowSortField) => void;
  onStatusFilterChange: (value: WorkflowStatusFilter) => void;
  onToggleStatus: (workflow: Workflow) => void;
  page: number;
  pageCount: number;
  pageSize: number;
  rows: Workflow[];
  searchValue: string;
  setPageSize: (size: number) => void;
  sortField: WorkflowSortField;
  sortOrder: WorkflowSortOrder;
  statusFilter: WorkflowStatusFilter;
  total: number;
  workflowsError?: string | null;
  workflowsLicenseError?: boolean;
}) {
  const statusFilterOptions: Array<ColumnFilterOption<WorkflowStatusFilter>> = [
    { key: 'all', label: '全部' },
    { key: 'ACTIVE', label: '已启用' },
    { key: 'PAUSED', label: '已暂停' },
  ];
  const executionFilterOptions: Array<ColumnFilterOption<WorkflowExecutionFilter>> = [
    { key: 'all', label: '全部' },
    { key: 'RUNNING', label: '运行中' },
    { key: 'SUCCESS', label: '成功' },
    { key: 'FAILED', label: '失败' },
    { key: 'PENDING', label: '等待中' },
    { key: 'RETRYING', label: '重试中' },
    { key: 'CANCELED', label: '已取消' },
    { key: 'UNKNOWN', label: '未运行' },
  ];
  const alertFilterOptions = useMemo<Array<ColumnFilterOption<WorkflowAlertFilter>>>(() => {
    const options: Array<ColumnFilterOption<WorkflowAlertFilter>> = [
      { key: 'all', label: '全部' },
      { key: 'bound', label: '已绑定' },
      { key: 'unbound', label: '未绑定' },
    ];
    channelsList
      .filter((channel): channel is { id: number; name?: string } => Boolean(channel.id))
      .forEach((channel) => {
        options.push({ label: channel.name || `通道 ${channel.id}`, key: `channel:${channel.id}` });
      });
    return options;
  }, [channelsList]);

  const activeFilterCount = [
    statusFilter !== 'all',
    executionFilter !== 'all',
    alertFilter !== 'all',
  ].filter(Boolean).length;

  return (
    <div className="space-y-6">
      <TableToolbar
        action={(
          <>
            <Button
              onClick={onRefresh}
              variant="secondary"
              className="h-9 px-3 text-xs font-bold"
              disabled={refreshing}
              title="刷新工作流运行状态"
              aria-label="刷新工作流运行状态"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              刷新
            </Button>
            {activeFilterCount > 0 ? <Button onClick={onClearFilters} variant="ghost" className="h-9 px-3 text-xs font-bold text-primary">
              <Sliders className="h-3.5 w-3.5" />
              清除筛选
            </Button> : null}
            <Button onClick={onImport} variant="secondary" className="h-9 px-3 text-xs font-bold"><Upload className="h-3.5 w-3.5" />导入工作流</Button>
            <Button onClick={onCreate} variant="primary" className="h-9 px-4 text-xs font-bold shadow-sm">
              <Plus className="h-3.5 w-3.5" />
              新建工作流
            </Button>
          </>
        )}
        onSearchChange={onSearchChange}
        searchPlaceholder="搜索工作流名称、描述、周期或 Cron"
        searchValue={searchValue}
      />

      {workflowsError ? (
        <div className={workflowsLicenseError
          ? 'overflow-hidden rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50 via-white to-orange-50 shadow-sm'
          : 'flex items-start justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900 shadow-sm'}>
          <div className={workflowsLicenseError ? 'flex items-start gap-4 px-5 py-4' : 'flex min-w-0 items-start gap-3'}>
            {workflowsLicenseError ? (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <LockKeyhole className="h-5 w-5" />
              </div>
            ) : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-sm font-bold text-amber-950">{workflowsLicenseError ? '高级任务调度暂不可用' : '任务调度加载失败'}</div>
                {workflowsLicenseError ? <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-[10px] font-bold text-amber-800">企业版功能</span> : null}
              </div>
              <div className="mt-1 text-xs leading-5 text-amber-800">{workflowsLicenseError ? '当前实例尚未启用高级任务调度，请开通企业版授权后继续使用。' : '任务调度数据加载失败，请检查网络或后端服务状态后重试。'}</div>
              {workflowsLicenseError ? <div className="mt-2 text-[11px] text-amber-700/80">如已配置授权，请检查授权文件和部署实例 ID。</div> : <div className="mt-1 truncate text-[11px] text-amber-700/80">接口提示：{workflowsError}</div>}
            </div>
          </div>
          {workflowsLicenseError ? <div className="shrink-0 px-5 py-4"><Button onClick={onOpenPlatformSettings} variant="secondary" className="h-8 px-3 text-xs font-bold">查看授权状态</Button></div> : null}
        </div>
      ) : null}

      <TableShell>
        <table className="min-w-[1180px] w-full border-collapse text-left text-sm">
          <thead className="border-b border-border-subtle bg-slate-50/70 text-xs font-semibold text-slate-500">
            <tr>
              <th className="px-5 py-3 font-semibold">
                <SortHeader field="name" label="工作流" onChange={onSortChange} sortField={sortField} sortOrder={sortOrder} />
              </th>
              <th className="px-5 py-3 font-semibold">
                <ColumnFilterHeader
                  activeValue={statusFilter}
                  label="启用状态"
                  onChange={onStatusFilterChange}
                  options={statusFilterOptions}
                />
              </th>
              <th className="px-5 py-3 font-semibold">
                <SortHeader field="schedule" label="定时执行" onChange={onSortChange} sortField={sortField} sortOrder={sortOrder} />
              </th>
              <th className="px-5 py-3 font-semibold">
                <ColumnFilterHeader
                  activeValue={executionFilter}
                  label="最近运行"
                  onChange={onExecutionFilterChange}
                  options={executionFilterOptions}
                />
              </th>
              <th className="px-5 py-3 font-semibold">
                <ColumnFilterHeader
                  activeValue={alertFilter}
                  label="告警策略"
                  onChange={onAlertFilterChange}
                  options={alertFilterOptions}
                />
              </th>
              <th className="px-5 py-3 font-semibold">时间</th>
              <th className="px-5 py-3 text-right font-semibold">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle bg-white">
            {loading && rows.length === 0 ? (
              workflowSkeletonRows.map((_, rowIndex) => (
                <tr key={rowIndex}>
                  <td className="px-5 py-3">
                    <div className="flex items-start gap-2">
                      <div className="mt-0.5 h-4 w-4 shrink-0 animate-pulse rounded bg-slate-100" />
                      <div className="min-w-0 flex-1">
                        <div className="h-4 animate-pulse rounded bg-slate-200" style={{ width: `${rowIndex % 2 === 0 ? 58 : 42}%` }} />
                        <div className="mt-2 h-3 w-44 max-w-full animate-pulse rounded bg-slate-100" />
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3"><div className="h-6 w-16 animate-pulse rounded-full bg-slate-100" /></td>
                  <td className="px-5 py-3">
                    <div className="h-3 w-28 animate-pulse rounded bg-slate-100" />
                    <div className="mt-2 h-3 w-36 animate-pulse rounded bg-slate-100" />
                  </td>
                  <td className="px-5 py-3"><div className="h-6 w-16 animate-pulse rounded-full bg-slate-100" /></td>
                  <td className="px-5 py-3"><div className="h-3 w-20 animate-pulse rounded bg-slate-100" /></td>
                  <td className="px-5 py-3">
                    <div className="h-3 w-28 animate-pulse rounded bg-slate-100" />
                    <div className="mt-2 h-3 w-28 animate-pulse rounded bg-slate-100" />
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex justify-end gap-1.5">
                      {Array.from({ length: 5 }).map((_, index) => (
                        <div key={index} className="h-7 w-7 animate-pulse rounded-md bg-slate-100" />
                      ))}
                    </div>
                  </td>
                </tr>
              ))
            ) : rows.length ? (
              rows.map((workflow) => {
                const executionStatus = runningWorkflowId === workflow.id ? 'RUNNING' : workflow.latestExecutionStatus;
                const scheduleBadge = workflowScheduleBadge(workflow);
                return (
                <tr key={workflow.id} className="transition-colors hover:bg-slate-50/50">
                  <td className="max-w-[300px] px-5 py-3">
                    <div className="flex min-w-0 items-start gap-2">
                      <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <div className="min-w-0">
                        <Tooltip asChild content="进入任务编排"><button
                          type="button"
                          onClick={() => onDesignerOpen(workflow)}
                          className="block max-w-full truncate text-left font-bold text-slate-900 transition-colors hover:text-primary hover:underline"

                        >
                          {workflow.name}
                        </button></Tooltip>
                        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-xs font-medium text-slate-400">
                          <span className="shrink-0 rounded bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-500 ring-1 ring-slate-200">ID {workflow.id}</span>
                          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">{workflow.nodeCount} 个节点</span>
                          {workflow.description ? <Tooltip asChild content={workflow.description}><span className="truncate">{workflow.description}</span></Tooltip> : null}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <Tooltip asChild content="点击切换启用/暂停"><button
                      onClick={() => onToggleStatus(workflow)}
                      className="transition hover:opacity-80 focus:outline-none flex"

                    >
                      <Badge tone={workflow.status === 'ACTIVE' ? 'success' : 'neutral'} className="font-semibold">
                        {workflow.status === 'ACTIVE' ? '已启用' : '已暂停'}
                      </Badge>
                    </button></Tooltip>
                  </td>
                  <td className="max-w-[250px] px-5 py-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${scheduleBadge.dotClassName}`} />
                        <span className="shrink-0 text-[11px] font-bold text-slate-500">{scheduleBadge.label}</span>
                        <Tooltip asChild content={workflow.period || workflow.cron || '手动触发'}><span className="truncate text-xs font-bold text-slate-700">
                          {workflow.period || workflow.cron || '手动触发'}
                        </span></Tooltip>
                      </div>
                      <Tooltip asChild content={workflow.cron || '-'}><div className="truncate font-mono text-[11px] font-semibold text-slate-400">
                        {workflow.cron || '无 Cron'}
                      </div></Tooltip>
                      <Tooltip asChild content={workflow.nextRunTime}><div className="truncate text-[11px] font-medium text-slate-400">
                        下次：{workflow.cron.trim() ? (workflow.status === 'ACTIVE' ? workflow.nextRunTime : '已暂停') : '仅手动运行'}
                      </div></Tooltip>
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <div className="space-y-1">
                      <Tooltip asChild content="查看执行记录和日志"><button
                        type="button"
                        onClick={() => onLogsOpen(workflow)}
                        className="flex transition hover:opacity-80 focus:outline-none"

                      >
                        <Badge tone={executionStatusTone(executionStatus)} className="font-semibold">
                          {executionStatus === 'UNKNOWN' ? '未运行' : schedulerStatusLabel(executionStatus)}
                        </Badge>
                      </button></Tooltip>
                      <Tooltip asChild content={workflow.lastRunTime}><div className="truncate text-[11px] font-medium text-slate-400">
                        {workflow.lastRunTime}
                      </div></Tooltip>
                    </div>
                  </td>
                  <td className="max-w-[220px] px-5 py-3 text-xs font-semibold text-slate-500">
                    <div className="min-w-0">
                      <Tooltip asChild content={workflow.alertChannelId ? channelsList.find((channel) => channel.id === workflow.alertChannelId)?.name ?? `通道 ${workflow.alertChannelId}` : '未绑定渠道'}><div className="truncate text-slate-600">
                        {workflow.alertChannelId ? channelsList.find((channel) => channel.id === workflow.alertChannelId)?.name ?? `通道 ${workflow.alertChannelId}` : '未绑定渠道'}
                      </div></Tooltip>
                      <Tooltip asChild content={workflowAlertRuleLabel(workflow.alertRule)}><div className="mt-0.5 truncate text-[11px] text-slate-400">
                        {workflowAlertRuleLabel(workflow.alertRule)}
                      </div></Tooltip>
                    </div>
                  </td>
                  <td className="min-w-[170px] px-5 py-3 text-xs font-semibold text-slate-500">
                    <div className="space-y-0.5">
                      <Tooltip asChild content={workflow.updatedAt}><div className="truncate">更新：{workflow.updatedAt}</div></Tooltip>
                      <Tooltip asChild content={workflow.createdAt}><div className="truncate text-[11px] text-slate-400">创建：{workflow.createdAt}</div></Tooltip>
                      <Tooltip asChild content={workflow.creatorName ?? '-'}><div className="truncate text-[11px] text-slate-400">
                        创建人：{workflow.creatorName ?? '-'}
                      </div></Tooltip>
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex justify-end gap-1.5">
                      <Button onClick={() => onScheduleOpen(workflow)} variant="ghost" className="h-7 w-7 p-0" title="调度设置" aria-label="调度设置">
                        <CalendarClock className="h-3.5 w-3.5" />
                      </Button>
                      <Button onClick={() => onDesignerOpen(workflow)} variant="ghost" className="h-7 w-7 p-0" title="任务编排" aria-label="任务编排">
                        <Waypoints className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        onClick={() => runningWorkflowId === workflow.id ? onCancelRun(workflow) : onRun(workflow)}
                        variant="ghost"
                        className={`h-7 w-7 p-0 ${runningWorkflowId === workflow.id ? 'text-rose-600 hover:text-rose-700' : ''}`}
                        title={runningWorkflowId === workflow.id ? '取消运行' : workflow.latestVersion ? `运行发布版本 ${workflow.latestVersion}` : '尚未发布工作流版本'}
                        aria-label={runningWorkflowId === workflow.id ? '取消运行' : '运行发布版本'}
                      >
                        {runningWorkflowId === workflow.id ? <X className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      </Button>
                      <Button onClick={() => onLogsOpen(workflow)} variant="ghost" className="h-7 px-2 text-xs" title="运行日志" aria-label="运行日志">
                        <Terminal className="h-3.5 w-3.5" />
                        日志
                      </Button>
                      <Button onClick={() => onExport(workflow)} variant="ghost" className="h-7 w-7 p-0" title="导出工作流" aria-label="导出工作流"><Download className="h-3.5 w-3.5" /></Button>
                      <Button onClick={() => onCopy(workflow)} variant="ghost" className="h-7 w-7 p-0" title="复制工作流" aria-label="复制工作流">
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button onClick={() => onDelete(workflow)} variant="ghost" className="h-7 w-7 p-0 text-rose-600 hover:text-rose-700" title="删除" aria-label="删除">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </td>
                </tr>
                );
              })
            ) : (
              <TableEmpty colSpan={7} message={activeFilterCount > 0 || searchValue ? '当前筛选无匹配工作流' : '暂无工作流'} />
            )}
          </tbody>
        </table>
        <TablePagination
          disabled={loading}
          end={Math.min(page * pageSize, total)}
          onPageChange={onPageChange}
          onPageSizeChange={setPageSize}
          page={page}
          pageCount={pageCount}
          pageSize={pageSize}
          start={(page - 1) * pageSize + 1}
          total={total}
        />
      </TableShell>
    </div>
  );
}
