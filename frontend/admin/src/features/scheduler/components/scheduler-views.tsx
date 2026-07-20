'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, GitBranch, Link2, Play, Plus, Search, Settings2, Sliders, Terminal, Trash2, Waypoints, X } from 'lucide-react';
import { Button, Badge } from '@/components/ui';
import { TableEmpty, TablePagination, TableShell, TableToolbar } from '@/components/data-display/table-shell';
import { ColumnFilterHeader, SortHeader, type ColumnFilterOption } from '@/components/data-display/table-column-controls';
import type { AtomicSchedulerJob } from '@/features/scheduler/api-adapters';
import { executionStatusTone, schedulerStatusLabel } from '@/features/scheduler/status';
import type {
  Workflow,
  WorkflowAlertFilter,
  WorkflowEdge,
  WorkflowExecutionFilter,
  WorkflowNode,
  WorkflowSortField,
  WorkflowSortOrder,
  WorkflowStatusFilter,
} from '@/features/scheduler/types';
import { WORKFLOW_ALERT_EVENTS } from '@/features/scheduler/types';

const workflowSkeletonRows = Array.from({ length: 7 });
const workflowNodeWidth = 256;
const workflowNodeHeight = 164;
const workflowNodeAnchorY = 62;
const defaultNodeMaxRetries = 0;
const defaultNodeRetryInterval = 60;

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

function sortWorkflowNodesByExecutionOrder(nodes: WorkflowNode[], edges: WorkflowEdge[]) {
  const sortedNodes = [...nodes].sort((left, right) => left.x - right.x || left.y - right.y || left.jobName.localeCompare(right.jobName));
  const nodeById = new Map(sortedNodes.map((node) => [node.id, node]));
  const indegree = new Map(sortedNodes.map((node) => [node.id, 0]));
  const outgoing = new Map(sortedNodes.map((node) => [node.id, [] as string[]]));

  edges.forEach((edge) => {
    if (!nodeById.has(edge.from) || !nodeById.has(edge.to)) return;
    indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
    outgoing.get(edge.from)?.push(edge.to);
  });

  const queue = sortedNodes.filter((node) => (indegree.get(node.id) ?? 0) === 0);
  const ordered: WorkflowNode[] = [];
  const visited = new Set<string>();

  while (queue.length > 0) {
    queue.sort((left, right) => left.x - right.x || left.y - right.y || left.jobName.localeCompare(right.jobName));
    const current = queue.shift();
    if (!current || visited.has(current.id)) continue;
    visited.add(current.id);
    ordered.push(current);

    const nextIds = outgoing.get(current.id) ?? [];
    nextIds
      .map((id) => nodeById.get(id))
      .filter((node): node is WorkflowNode => Boolean(node))
      .sort((left, right) => left.x - right.x || left.y - right.y || left.jobName.localeCompare(right.jobName))
      .forEach((nextNode) => {
        const nextIndegree = (indegree.get(nextNode.id) ?? 0) - 1;
        indegree.set(nextNode.id, nextIndegree);
        if (nextIndegree === 0) queue.push(nextNode);
      });
  }

  sortedNodes.forEach((node) => {
    if (!visited.has(node.id)) ordered.push(node);
  });
  return ordered;
}

function isLinearWorkflowGraph(nodes: WorkflowNode[], edges: WorkflowEdge[]) {
  if (nodes.length <= 1) return true;
  if (edges.length !== nodes.length - 1) return false;

  const nodeIds = new Set(nodes.map((node) => node.id));
  const incoming = new Map(nodes.map((node) => [node.id, 0]));
  const outgoing = new Map(nodes.map((node) => [node.id, 0]));

  for (const edge of edges) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) return false;
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
    outgoing.set(edge.from, (outgoing.get(edge.from) ?? 0) + 1);
    if ((incoming.get(edge.to) ?? 0) > 1 || (outgoing.get(edge.from) ?? 0) > 1) return false;
  }

  return nodes.filter((node) => (incoming.get(node.id) ?? 0) === 0).length === 1
    && nodes.filter((node) => (outgoing.get(node.id) ?? 0) === 0).length === 1;
}

function nodeRuntimeBadges(node: WorkflowNode) {
  const badges: Array<{ label: string; tone: 'neutral' | 'warning' | 'danger' }> = [];
  if (node.maxRetries !== defaultNodeMaxRetries) {
    badges.push({ label: node.maxRetries > 0 ? `重试 ${node.maxRetries} 次` : '不重试', tone: 'warning' });
  }
  if (node.retryInterval !== defaultNodeRetryInterval) {
    badges.push({ label: `间隔 ${node.retryInterval}s`, tone: 'neutral' });
  }
  if (node.timeoutMinutes > 0) {
    badges.push({ label: `超时 ${node.timeoutMinutes}m`, tone: 'warning' });
  }
  if (node.onTimeout === 'KILL_AND_ALARM') {
    badges.push({ label: '超时终止', tone: 'danger' });
  }
  return badges;
}

export function WorkflowListView({
  alertFilter,
  channelsList,
  executionFilter,
  onCreate,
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
  runningWorkflowId,
  onScheduleOpen,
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
}: {
  alertFilter: WorkflowAlertFilter;
  channelsList: Array<{ id?: number; name?: string }>;
  executionFilter: WorkflowExecutionFilter;
  onCreate: () => void;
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
  runningWorkflowId: number | null;
  onScheduleOpen: (workflow: Workflow) => void;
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
            {activeFilterCount > 0 ? <Button onClick={onClearFilters} variant="ghost" className="h-9 px-3 text-xs font-bold text-primary">
              <Sliders className="h-3.5 w-3.5" />
              清除筛选
            </Button> : null}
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
                        <button
                          type="button"
                          onClick={() => onDesignerOpen(workflow)}
                          className="block max-w-full truncate text-left font-bold text-slate-900 transition-colors hover:text-primary hover:underline"
                          title="进入任务编排"
                        >
                          {workflow.name}
                        </button>
                        <div className="mt-1 flex min-w-0 items-center gap-2 text-xs font-medium text-slate-400">
                          <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 ring-1 ring-slate-200">{workflow.nodeCount} 个节点</span>
                          {workflow.description ? <span className="truncate" title={workflow.description}>{workflow.description}</span> : null}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <button
                      onClick={() => onToggleStatus(workflow)}
                      className="transition hover:opacity-80 focus:outline-none flex"
                      title="点击切换启用/暂停"
                    >
                      <Badge tone={workflow.status === 'ACTIVE' ? 'success' : 'neutral'} className="font-semibold">
                        {workflow.status === 'ACTIVE' ? '已启用' : '已暂停'}
                      </Badge>
                    </button>
                  </td>
                  <td className="max-w-[250px] px-5 py-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${scheduleBadge.dotClassName}`} />
                        <span className="shrink-0 text-[11px] font-bold text-slate-500">{scheduleBadge.label}</span>
                        <span className="truncate text-xs font-bold text-slate-700" title={workflow.period || workflow.cron || '手动触发'}>
                          {workflow.period || workflow.cron || '手动触发'}
                        </span>
                      </div>
                      <div className="truncate font-mono text-[11px] font-semibold text-slate-400" title={workflow.cron || '-'}>
                        {workflow.cron || '无 Cron'}
                      </div>
                      <div className="truncate text-[11px] font-medium text-slate-400" title={workflow.nextRunTime}>
                        下次：{workflow.cron.trim() ? (workflow.status === 'ACTIVE' ? workflow.nextRunTime : '已暂停') : '仅手动运行'}
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <div className="space-y-1">
                      <button
                        type="button"
                        onClick={() => onLogsOpen(workflow)}
                        className="flex transition hover:opacity-80 focus:outline-none"
                        title="查看执行记录和日志"
                      >
                        <Badge tone={executionStatusTone(executionStatus)} className="font-semibold">
                          {executionStatus === 'UNKNOWN' ? '未运行' : schedulerStatusLabel(executionStatus)}
                        </Badge>
                      </button>
                      <div className="truncate text-[11px] font-medium text-slate-400" title={workflow.lastRunTime}>
                        {workflow.lastRunTime}
                      </div>
                    </div>
                  </td>
                  <td className="max-w-[220px] px-5 py-3 text-xs font-semibold text-slate-500">
                    <div className="min-w-0">
                      <div className="truncate text-slate-600" title={workflow.alertChannelId ? channelsList.find((channel) => channel.id === workflow.alertChannelId)?.name ?? `通道 ${workflow.alertChannelId}` : '未绑定渠道'}>
                        {workflow.alertChannelId ? channelsList.find((channel) => channel.id === workflow.alertChannelId)?.name ?? `通道 ${workflow.alertChannelId}` : '未绑定渠道'}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-400" title={workflowAlertRuleLabel(workflow.alertRule)}>
                        {workflowAlertRuleLabel(workflow.alertRule)}
                      </div>
                    </div>
                  </td>
                  <td className="min-w-[170px] px-5 py-3 text-xs font-semibold text-slate-500">
                    <div className="space-y-0.5">
                      <div className="truncate" title={workflow.updatedAt}>更新：{workflow.updatedAt}</div>
                      <div className="truncate text-[11px] text-slate-400" title={workflow.createdAt}>创建：{workflow.createdAt}</div>
                      <div className="truncate text-[11px] text-slate-400" title={workflow.creatorName ?? '-'}>
                        创建人：{workflow.creatorName ?? '-'}
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex justify-end gap-1.5">
                      <Button onClick={() => onScheduleOpen(workflow)} variant="ghost" className="h-7 w-7 p-0" title="运行配置" aria-label="运行配置">
                        <Settings2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button onClick={() => onDesignerOpen(workflow)} variant="ghost" className="h-7 w-7 p-0" title="任务编排" aria-label="任务编排">
                        <Waypoints className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        onClick={() => runningWorkflowId === workflow.id ? onCancelRun(workflow) : onRun(workflow)}
                        variant="ghost"
                        className={`h-7 w-7 p-0 ${runningWorkflowId === workflow.id ? 'text-rose-600 hover:text-rose-700' : ''}`}
                        disabled={workflow.nodeCount === 0}
                        title={runningWorkflowId === workflow.id ? '取消运行' : workflow.nodeCount === 0 ? '当前工作流没有节点，无法运行' : '运行发布版本'}
                        aria-label={runningWorkflowId === workflow.id ? '取消运行' : '运行发布版本'}
                      >
                        {runningWorkflowId === workflow.id ? <X className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      </Button>
                      <Button onClick={() => onLogsOpen(workflow)} variant="ghost" className="h-7 px-2 text-xs" title="运行日志" aria-label="运行日志">
                        <Terminal className="h-3.5 w-3.5" />
                        日志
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

export function WorkflowDesignerView({
  canvasRef,
  atomicJobs,
  connectingFromId,
  runConsoleOpen,
  runLogs,
  designerEdges,
  designerNodes,
  isRunning,
  onAnchorClick,
  onCanvasClick,
  onCanvasDrop,
  onClearLogs,
  onCloseConsole,
  onDeleteEdge,
  onDeleteNode,
  onDragStartFromPool,
  onNodeConfigOpen,
  onNodeMouseDown,
  onReorderExecutionOrder,
  onToggleEdgeStrategy,
}: {
  atomicJobs: AtomicSchedulerJob[];
  canvasRef: React.RefObject<HTMLDivElement | null>;
  connectingFromId: string | null;
  runConsoleOpen: boolean;
  runLogs: string[];
  designerEdges: WorkflowEdge[];
  designerNodes: WorkflowNode[];
  isRunning: boolean;
  onAnchorClick: (event: React.MouseEvent, nodeId: string) => void;
  onCanvasClick: () => void;
  onCanvasDrop: (event: React.DragEvent) => void;
  onClearLogs: () => void;
  onCloseConsole: () => void;
  onDeleteEdge: (edge: WorkflowEdge) => void;
  onDeleteNode: (nodeId: string) => void;
  onDragStartFromPool: (event: React.DragEvent, job: AtomicSchedulerJob) => void;
  onNodeConfigOpen: (node: WorkflowNode) => void;
  onNodeMouseDown: (event: React.MouseEvent, nodeId: string) => void;
  onReorderExecutionOrder: (nodes: WorkflowNode[]) => void;
  onToggleEdgeStrategy: (event: React.MouseEvent, edge: WorkflowEdge) => void;
}) {
  const logViewportRef = useRef<HTMLDivElement>(null);
  const canvasPanRef = useRef({ startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [jobKeyword, setJobKeyword] = useState('');
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [isCanvasPanning, setIsCanvasPanning] = useState(false);
  const [draggingOrderNodeId, setDraggingOrderNodeId] = useState<string | null>(null);
  const [orderDropTarget, setOrderDropTarget] = useState<{ nodeId: string; placement: 'before' | 'after' } | null>(null);
  const [jobSidebarOpen, setJobSidebarOpen] = useState(true);
  const [orderSidebarOpen, setOrderSidebarOpen] = useState(true);
  const jobDescriptionById = useMemo(() => {
    return new Map(atomicJobs.map((job) => [job.id, job.desc]));
  }, [atomicJobs]);
  const designerNodeById = useMemo(() => {
    return new Map(designerNodes.map((node) => [node.id, node]));
  }, [designerNodes]);
  const edgeIndexes = useMemo(() => {
    const incoming = new Set<string>();
    const outgoing = new Set<string>();
    const edgeKeys = new Set<string>();
    for (const edge of designerEdges) {
      incoming.add(edge.to);
      outgoing.add(edge.from);
      edgeKeys.add(`${edge.from}->${edge.to}`);
    }
    return { edgeKeys, incoming, outgoing };
  }, [designerEdges]);
  const orderedDesignerNodes = useMemo(
    () => sortWorkflowNodesByExecutionOrder(designerNodes, designerEdges),
    [designerEdges, designerNodes],
  );
  const canReorderExecutionOrder = useMemo(
    () => isLinearWorkflowGraph(designerNodes, designerEdges),
    [designerEdges, designerNodes],
  );
  const filteredAtomicJobs = useMemo(() => {
    const keyword = jobKeyword.trim().toLowerCase();
    if (!keyword) return atomicJobs;
    return atomicJobs.filter((job) =>
      [job.name, job.desc, job.type].some((value) => value.toLowerCase().includes(keyword)),
    );
  }, [atomicJobs, jobKeyword]);
  const canvasSize = useMemo(() => {
    const right = designerNodes.reduce((max, node) => Math.max(max, node.x + workflowNodeWidth), 960);
    const bottom = designerNodes.reduce((max, node) => Math.max(max, node.y + workflowNodeHeight), 520);
    return {
      width: Math.max(right + 120, 960),
      height: Math.max(bottom + 120, 520),
    };
  }, [designerNodes]);

  useEffect(() => {
    if (!runConsoleOpen) return;
    const viewport = logViewportRef.current;
    if (!viewport) return;
    viewport.scrollTop = viewport.scrollHeight;
  }, [runConsoleOpen, runLogs]);

  useEffect(() => {
    if (!isCanvasPanning) return;
    const handleMouseMove = (event: MouseEvent) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const deltaX = event.clientX - canvasPanRef.current.startX;
      const deltaY = event.clientY - canvasPanRef.current.startY;
      canvas.scrollLeft = canvasPanRef.current.scrollLeft - deltaX;
      canvas.scrollTop = canvasPanRef.current.scrollTop - deltaY;
    };
    const handleMouseUp = () => setIsCanvasPanning(false);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [canvasRef, isCanvasPanning]);

  useEffect(() => {
    return () => {
      if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    };
  }, []);

  const startCanvasPan = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvasPanRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: canvas.scrollLeft,
      scrollTop: canvas.scrollTop,
    };
    setIsCanvasPanning(true);
    event.preventDefault();
  };

  const highlightDesignerNode = (nodeId: string) => {
    if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    setFocusedNodeId(nodeId);
    focusTimerRef.current = setTimeout(() => {
      setFocusedNodeId(null);
      focusTimerRef.current = null;
    }, 2200);
  };

  const scrollToDesignerNode = (node: WorkflowNode) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    highlightDesignerNode(node.id);
    canvas.scrollTo({
      left: Math.max(0, node.x - canvas.clientWidth / 2 + workflowNodeWidth / 2),
      top: Math.max(0, node.y - canvas.clientHeight / 2 + workflowNodeHeight / 2),
      behavior: 'smooth',
    });
  };

  const updateOrderDropTarget = (event: React.DragEvent, targetNodeId: string) => {
    if (!canReorderExecutionOrder || !draggingOrderNodeId || draggingOrderNodeId === targetNodeId) {
      setOrderDropTarget(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setOrderDropTarget({
      nodeId: targetNodeId,
      placement: event.clientY < rect.top + rect.height / 2 ? 'before' : 'after',
    });
  };

  const reorderExecutionOrder = () => {
    if (!canReorderExecutionOrder || !draggingOrderNodeId || !orderDropTarget || draggingOrderNodeId === orderDropTarget.nodeId) return;
    const fromIndex = orderedDesignerNodes.findIndex((node) => node.id === draggingOrderNodeId);
    const dropIndex = orderedDesignerNodes.findIndex((node) => node.id === orderDropTarget.nodeId);
    const toIndex = orderDropTarget.placement === 'after' ? dropIndex + 1 : dropIndex;
    if (fromIndex < 0 || toIndex < 0) return;

    const nextNodes = [...orderedDesignerNodes];
    const [movedNode] = nextNodes.splice(fromIndex, 1);
    const adjustedToIndex = fromIndex < toIndex ? toIndex - 1 : toIndex;
    nextNodes.splice(adjustedToIndex, 0, movedNode);
    onReorderExecutionOrder(nextNodes);
    highlightDesignerNode(movedNode.id);
    setOrderDropTarget(null);
  };
  const designerLayoutGridClass = jobSidebarOpen
    ? orderSidebarOpen
      ? 'lg:grid-cols-[280px_minmax(0,1fr)_288px]'
      : 'lg:grid-cols-[280px_minmax(0,1fr)_40px]'
    : orderSidebarOpen
      ? 'lg:grid-cols-[40px_minmax(0,1fr)_288px]'
      : 'lg:grid-cols-[40px_minmax(0,1fr)_40px]';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className={`grid min-h-0 flex-1 grid-cols-1 gap-4 ${designerLayoutGridClass}`}>
        {jobSidebarOpen ? (
          <div className="flex min-h-0 flex-col rounded-xl border border-border-subtle bg-white shadow-card">
            <div className="border-b border-border-subtle px-3 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="block text-xs font-bold text-foreground">可编排作业</span>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">拖入画布添加为工作流节点。</p>
                </div>
                <button
                  type="button"
                  onClick={() => setJobSidebarOpen(false)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-slate-100 hover:text-foreground"
                  title="收起可编排作业"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 flex-col p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={jobKeyword}
                  onChange={(event) => setJobKeyword(event.target.value)}
                  placeholder="搜索作业"
                  className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-xs font-medium placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>
              <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1 select-none">
                {filteredAtomicJobs.length ? filteredAtomicJobs.map((job) => (
                  <div
                    key={job.id}
                    draggable={!isRunning}
                    onDragStart={(event) => onDragStartFromPool(event, job)}
                    className={`group flex min-w-0 w-full flex-col gap-1 rounded-lg border border-border bg-zinc-50/50 p-3 transition-all ${isRunning ? 'cursor-not-allowed opacity-50' : 'cursor-grab shadow-sm hover:-translate-y-0.5 hover:border-primary/20 hover:bg-white hover:shadow-md active:cursor-grabbing'}`}
                  >
                    <div className="flex min-w-0 w-full items-center gap-2">
                      <span className={`w-10 shrink-0 rounded px-1.5 py-0.5 text-center text-xs font-bold leading-none ${job.type === 'SQL' ? 'border border-blue-100 bg-blue-50 text-blue-600' : 'border border-amber-100 bg-amber-50 text-amber-600'}`}>{job.type}</span>
                      <span className="flex-1 truncate text-xs font-semibold text-foreground transition-colors group-hover:text-primary" title={job.name}>{job.name}</span>
                    </div>
                    {job.desc ? (
                      <span className="block w-full truncate pl-12 text-xs text-muted-foreground" title={job.desc}>{job.desc}</span>
                    ) : null}
                  </div>
                )) : (
                  <div className="rounded-lg border border-dashed border-border bg-slate-50/70 p-4 text-center text-xs font-medium text-muted-foreground">
                    {atomicJobs.length ? '未找到匹配的作业。' : '暂无可编排的 Flink 作业，请先在开发运维中新建作业。'}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="hidden min-h-0 rounded-xl border border-border-subtle bg-white shadow-card lg:flex">
            <button
              type="button"
              onClick={() => setJobSidebarOpen(true)}
              className="flex h-full w-full flex-col items-center gap-2 px-2 py-3 text-muted-foreground transition-colors hover:bg-slate-50 hover:text-primary"
              title="展开可编排作业"
            >
              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              <span className="text-[10px] font-bold tracking-wider [writing-mode:vertical-rl]">可编排作业</span>
            </button>
          </div>
        )}

        <div className="flex min-h-0 min-w-0 flex-col rounded-xl border border-border-subtle bg-white shadow-card">
          <div className="flex items-center justify-between border-b border-border-subtle bg-zinc-50/50 px-4 py-3 backdrop-blur-sm">
            <span className="text-xs font-bold text-foreground">DAG 可视化拓扑连线画布</span>
            <span className="text-xs font-medium text-muted-foreground">双击节点可配置执行状态、重试和超时策略</span>
          </div>
          <div className="flex min-h-0 flex-1">
          <div ref={canvasRef} onDragOver={(event) => event.preventDefault()} onDrop={isRunning ? undefined : onCanvasDrop} className={`data-stream-bg flex-1 overflow-auto bg-slate-50/20 select-none ${isCanvasPanning ? 'cursor-grabbing' : 'cursor-grab'}`} onClick={onCanvasClick}>
            <div className="relative min-h-full min-w-full" style={{ width: `${canvasSize.width}px`, height: `${canvasSize.height}px` }} onMouseDown={startCanvasPan}>
              <svg className="absolute inset-0 z-0 pointer-events-none" width={canvasSize.width} height={canvasSize.height}>
                {designerEdges.map((edge, index) => {
                  const fromNode = designerNodeById.get(edge.from);
                  const toNode = designerNodeById.get(edge.to);
                  if (!fromNode || !toNode) return null;
                  const startX = fromNode.x + workflowNodeWidth;
                  const startY = fromNode.y + workflowNodeAnchorY;
                  const endX = toNode.x;
                  const endY = toNode.y + workflowNodeAnchorY;
                  const dx = Math.abs(endX - startX) * 0.5;
                  const pathData = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;
                  const strokeColor = edge.strategy === 'WAIT_SUCCESS' ? (fromNode.status === 'SUCCESS' ? '#10b981' : fromNode.status === 'FAILED' ? '#ef4444' : '#cbd5e1') : edge.strategy === 'WAIT_FAILED' ? (fromNode.status === 'FAILED' ? '#ef4444' : '#cbd5e1') : '#3b82f6';
                  const dashArray = fromNode.status === 'IDLE' || fromNode.status === 'PENDING' ? '4 4' : '0';

                  return (
                    <g key={`${edge.from}-${edge.to}-${index}`}>
                      <path d={pathData} fill="none" stroke={strokeColor} strokeWidth="2" strokeDasharray={dashArray} className="transition-all" />
                      <circle cx={endX} cy={endY} r="3.5" fill={strokeColor} />
                      <foreignObject x={(startX + endX) / 2 - 62} y={(startY + endY) / 2 - 14} width="124" height="28" className="overflow-visible">
                        <div className="pointer-events-auto flex items-center gap-1.5 rounded-lg border border-border bg-white px-2 py-1 shadow-sm transition-colors select-none">
                          <button onClick={(event) => !isRunning && onToggleEdgeStrategy(event, edge)} disabled={isRunning} className={`text-xs font-bold disabled:opacity-75 ${edge.strategy === 'WAIT_SUCCESS' ? 'text-emerald-600' : edge.strategy === 'WAIT_FAILED' ? 'text-rose-600' : 'text-blue-600'}`} title="点击切换依赖执行策略">
                            {edge.strategy === 'WAIT_SUCCESS' ? '成功触发' : edge.strategy === 'WAIT_FAILED' ? '失败触发' : '忽略失败'}
                          </button>
                          <div className="h-3 w-px bg-border" />
                          <button onClick={(event) => { event.stopPropagation(); onDeleteEdge(edge); }} disabled={isRunning} className="flex h-3.5 w-3.5 items-center justify-center rounded-full text-muted-foreground/60 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30" title="断开此依赖线">
                            <Trash2 className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      </foreignObject>
                    </g>
                  );
                })}
              </svg>

              {designerNodes.map((node) => {
                const hasIncomingEdge = edgeIndexes.incoming.has(node.id);
                const hasOutgoingEdge = edgeIndexes.outgoing.has(node.id);
                const isDuplicateTarget = connectingFromId !== null
                  && connectingFromId !== node.id
                  && edgeIndexes.edgeKeys.has(`${connectingFromId}->${node.id}`);
                const inputLocked = hasIncomingEdge || isDuplicateTarget;
                const outputLocked = hasOutgoingEdge && connectingFromId !== node.id;
                const inputAnchorTitle = hasIncomingEdge
                  ? '输入端已连接，需先删除现有连线'
                  : isDuplicateTarget
                    ? '节点依赖已存在，需先删除连接后再重新连接'
                    : '作为子依赖节点 (输入端)';
                const outputAnchorTitle = hasOutgoingEdge ? '输出端已连接，需先删除现有连线' : '拉出连接线 (输出端)';
                const jobDescription = node.jobDescription ?? jobDescriptionById.get(node.flinkJobId) ?? '';
                const runtimeBadges = nodeRuntimeBadges(node);

                return (
                <div
                  key={node.id}
                  style={{ left: `${node.x}px`, top: `${node.y}px` }}
                  onDoubleClick={() => !isRunning && onNodeConfigOpen(node)}
                  className={`group absolute z-10 flex min-h-[164px] w-64 cursor-pointer flex-col gap-2.5 rounded-xl border bg-white p-3.5 shadow-sm transition-all select-none ${!node.executionEnabled ? 'border-dashed border-amber-300 bg-amber-50/45 opacity-90' : node.status === 'SUCCESS' ? 'border-emerald-300 ring-2 ring-emerald-500/10' : node.status === 'RUNNING' ? 'animate-pulse border-amber-300 ring-2 ring-amber-500/10 shadow-[0_4px_12px_rgba(245,158,11,0.15)]' : node.status === 'FAILED' ? 'border-rose-300 ring-2 ring-rose-500/10' : node.status === 'PENDING' ? 'border-border bg-zinc-50 opacity-60' : 'hover:border-primary/25 hover:shadow-md'} ${focusedNodeId === node.id ? 'border-primary shadow-[0_0_0_2px_rgba(59,130,246,0.18),0_10px_22px_rgba(15,23,42,0.10)]' : ''}`}
                  title={node.executionEnabled ? '双击配置节点级调度属性' : '此节点已禁止执行，运行时会自动跳过'}
                >
                  <div onMouseDown={(event) => !isRunning && onNodeMouseDown(event, node.id)} className={`flex w-full items-start justify-between gap-3 border-b border-border-subtle pb-2 ${isRunning ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'}`}>
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${node.executionEnabled ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100' : 'bg-amber-100 text-amber-800 ring-1 ring-amber-200'}`} title={node.id}>{node.executionEnabled ? '节点' : '禁用'}</span>
                      <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${node.type === 'SQL' ? 'border border-blue-100 bg-blue-50 text-blue-600' : 'border border-amber-100 bg-amber-50 text-amber-600'}`}>{node.type}</span>
                    </div>
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${node.status === 'SUCCESS' ? 'bg-emerald-50 text-emerald-600' : node.status === 'RUNNING' ? 'bg-amber-50 text-amber-600' : node.status === 'FAILED' ? 'bg-rose-50 text-rose-600' : 'bg-slate-50 text-muted-foreground/70'}`}>
                      {node.status === 'RUNNING' && <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />}
                      {node.status === 'SUCCESS' && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                      {node.status === 'FAILED' && <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-ping" />}
                      {schedulerStatusLabel(node.status)}
                    </span>
                  </div>
                  <div className="flex min-h-0 flex-1 flex-col gap-2">
                    <div className={jobDescription ? 'min-h-[58px]' : 'min-h-10'}>
                      <div className="truncate text-sm font-bold leading-5 text-foreground" title={node.jobName}>{node.jobName}</div>
                      {jobDescription ? (
                        <div className="mt-1 line-clamp-2 break-words text-xs font-medium leading-[18px] text-muted-foreground" title={jobDescription}>
                          {jobDescription}
                        </div>
                      ) : null}
                    </div>
                    {runtimeBadges.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {runtimeBadges.map((badge) => (
                          <span
                            key={badge.label}
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              badge.tone === 'danger'
                                ? 'bg-rose-50 text-rose-600 ring-1 ring-rose-100'
                                : badge.tone === 'warning'
                                  ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-100'
                                  : 'bg-slate-100 text-slate-500 ring-1 ring-slate-200'
                            }`}
                          >
                            {badge.label}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    <div className="mt-auto flex items-center justify-between gap-2 border-t border-border-subtle pt-2">
                      <div className="flex min-w-0 items-center gap-2 text-[10px] font-semibold text-muted-foreground">
                        <span className={`inline-flex items-center gap-1 ${hasIncomingEdge ? 'text-primary' : 'text-muted-foreground/45'}`} title={hasIncomingEdge ? '已有上游输入' : '暂无上游输入'}>
                          <span className="h-1.5 w-1.5 rounded-full bg-current" />
                          入
                        </span>
                        <span className={`inline-flex items-center gap-1 ${hasOutgoingEdge ? 'text-primary' : 'text-muted-foreground/45'}`} title={hasOutgoingEdge ? '已有下游输出' : '暂无下游输出'}>
                          <span className="h-1.5 w-1.5 rounded-full bg-current" />
                          出
                        </span>
                        <span className="truncate">{node.executionEnabled ? `耗时 ${node.duration}` : '运行时跳过'}</span>
                      </div>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          if (!isRunning) onNodeConfigOpen(node);
                        }}
                        disabled={isRunning}
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground/60 transition-colors hover:bg-primary/8 hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
                        title="编辑运行策略"
                      >
                        <Sliders className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {!isRunning ? (
                    <>
                      <div
                        onClick={(event) => {
                          event.stopPropagation();
                          if (!inputLocked) onAnchorClick(event, node.id);
                        }}
                        className={`absolute -left-1.5 top-[56px] flex h-3.5 w-3.5 items-center justify-center rounded-full border bg-white shadow-sm transition-colors ${inputLocked ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-300' : connectingFromId !== null && connectingFromId !== node.id ? 'cursor-crosshair border-primary bg-primary/10 text-primary hover:bg-primary hover:text-white' : 'cursor-crosshair border-border text-muted-foreground/60 hover:border-primary'}`}
                        title={inputAnchorTitle}
                      >
                        <div className="h-1.5 w-1.5 rounded-full bg-current" />
                      </div>
                      <div
                        onClick={(event) => {
                          event.stopPropagation();
                          if (!outputLocked) onAnchorClick(event, node.id);
                        }}
                        className={`absolute -right-1.5 top-[56px] flex h-3.5 w-3.5 items-center justify-center rounded-full border bg-white shadow-sm transition-colors ${outputLocked ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-300' : connectingFromId === node.id ? 'cursor-crosshair border-primary bg-primary text-white' : 'cursor-crosshair border-border text-muted-foreground/60 hover:border-primary'}`}
                        title={outputAnchorTitle}
                      >
                        <Link2 className="h-2 w-2" />
                      </div>
                    </>
                  ) : null}
                  {!isRunning ? (
                    <button onClick={(event) => { event.stopPropagation(); onDeleteNode(node.id); }} className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-white text-muted-foreground shadow-sm transition-opacity hover:border-rose-200 hover:text-rose-600" title="从工作流中删除此任务">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
                );
              })}
            </div>
          </div>
          </div>
          <div className="flex items-center justify-between border-t border-border-subtle bg-zinc-50/50 px-6 py-2 text-xs font-semibold text-muted-foreground select-none">
            <span className="flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-primary" />
              运行说明：「保存草稿」只更新当前编排；「发布版本」生成生产快照；「运行草稿」会先保存再提交，定时调度和「运行发布版本」使用最新发布快照。禁止执行的节点会在运行时自动跳过。
            </span>
          </div>
        </div>
        {orderSidebarOpen ? (
          <aside className="hidden min-h-0 w-full shrink-0 flex-col rounded-xl border border-border-subtle bg-white shadow-card xl:flex">
            <div className="border-b border-border-subtle px-3 py-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setOrderSidebarOpen(false)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-slate-100 hover:text-foreground"
                  title="收起节点顺序"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                  <span className="text-xs font-bold text-foreground">节点顺序</span>
                  <Badge tone="neutral" className="text-[10px] font-bold">{orderedDesignerNodes.length} 个节点</Badge>
                </div>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {canReorderExecutionOrder ? '按依赖拓扑顺序展示，点击定位，拖拽可调整串行顺序。' : '按依赖拓扑顺序展示，非线性 DAG 仅支持点击定位。'}
              </p>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {orderedDesignerNodes.length ? (
                <div className="space-y-1.5">
                  {orderedDesignerNodes.map((node, index) => {
                    const hasIncomingEdge = edgeIndexes.incoming.has(node.id);
                    const hasOutgoingEdge = edgeIndexes.outgoing.has(node.id);
                    const selected = focusedNodeId === node.id;
                    return (
                      <button
                        key={node.id}
                        type="button"
                        draggable={!isRunning && canReorderExecutionOrder}
                        onDragStart={(event) => {
                          if (isRunning || !canReorderExecutionOrder) return;
                          event.dataTransfer.effectAllowed = 'move';
                          setDraggingOrderNodeId(node.id);
                        }}
                        onDragOver={(event) => {
                          if (isRunning) return;
                          event.preventDefault();
                          updateOrderDropTarget(event, node.id);
                        }}
                        onDragLeave={(event) => {
                          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                            setOrderDropTarget((current) => current?.nodeId === node.id ? null : current);
                          }
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          if (!isRunning) reorderExecutionOrder();
                        }}
                        onDragEnd={() => {
                          setDraggingOrderNodeId(null);
                          setOrderDropTarget(null);
                        }}
                        onClick={(event) => {
                          event.stopPropagation();
                          scrollToDesignerNode(node);
                        }}
                        className={`relative flex w-full min-w-0 items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors ${draggingOrderNodeId === node.id ? 'cursor-grabbing opacity-50' : isRunning ? 'cursor-not-allowed' : canReorderExecutionOrder ? 'cursor-grab' : 'cursor-pointer'} ${selected ? 'border-primary/30 bg-primary/5' : 'border-transparent hover:border-border hover:bg-slate-50'}`}
                        title={canReorderExecutionOrder ? node.jobName : `${node.jobName}，非线性 DAG 不支持在顺序列表中拖拽改依赖`}
                      >
                        {orderDropTarget?.nodeId === node.id && orderDropTarget.placement === 'before' ? (
                          <span className="pointer-events-none absolute left-2 right-2 top-0 h-0.5 rounded-full bg-primary shadow-[0_0_0_2px_rgba(59,130,246,0.12)]" />
                        ) : null}
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold ${node.executionEnabled ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100' : 'bg-amber-100 text-amber-800 ring-1 ring-amber-200'}`}>
                          {index + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-bold text-foreground">{node.jobName}</span>
                          <span className="mt-1 flex items-center gap-1.5 text-[10px] font-semibold text-muted-foreground">
                            <span className={`rounded px-1 py-0.5 ${node.type === 'SQL' ? 'bg-blue-50 text-blue-600' : 'bg-amber-50 text-amber-600'}`}>{node.type}</span>
                            {!node.executionEnabled ? <span className="rounded bg-amber-50 px-1 py-0.5 text-amber-700">禁用</span> : null}
                            <span className={hasIncomingEdge ? 'text-primary' : 'text-muted-foreground/45'}>入</span>
                            <span className={hasOutgoingEdge ? 'text-primary' : 'text-muted-foreground/45'}>出</span>
                          </span>
                        </span>
                        {orderDropTarget?.nodeId === node.id && orderDropTarget.placement === 'after' ? (
                          <span className="pointer-events-none absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-primary shadow-[0_0_0_2px_rgba(59,130,246,0.12)]" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border bg-slate-50/70 p-4 text-center text-xs font-medium text-muted-foreground">
                  暂无节点
                </div>
              )}
            </div>
          </aside>
        ) : (
          <aside className="hidden min-h-0 w-full rounded-xl border border-border-subtle bg-white shadow-card xl:flex">
            <button
              type="button"
              onClick={() => setOrderSidebarOpen(true)}
              className="flex h-full w-full flex-col items-center gap-2 px-2 py-3 text-muted-foreground transition-colors hover:bg-slate-50 hover:text-primary"
              title="展开节点顺序"
            >
              <ChevronLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="text-[10px] font-bold tracking-wider [writing-mode:vertical-rl]">节点顺序</span>
            </button>
          </aside>
        )}
      </div>

      {runConsoleOpen ? (
        <div className="fixed bottom-5 right-5 z-50 flex h-[min(20rem,calc(100vh-7rem))] w-[min(46rem,calc(100vw-2.5rem))] flex-col rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-zinc-300 shadow-2xl animate-in slide-in-from-bottom-6 duration-300">
          <div className="mb-2 flex shrink-0 items-center justify-between border-b border-slate-800 pb-2 select-none">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 shrink-0 text-amber-500" />
              <span className="font-bold text-zinc-400">Flink 作业流运行日志</span>
              {isRunning ? (
                <span className="inline-flex items-center gap-1 rounded border border-amber-800 bg-amber-950/80 px-1.5 py-0.2 text-xs font-bold text-amber-400 animate-pulse">运行中</span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded border border-emerald-800 bg-emerald-950/80 px-1.5 py-0.2 text-xs font-bold text-emerald-400">已完成</span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button onClick={onClearLogs} className="text-zinc-550 transition-colors hover:text-zinc-300">清空日志</button>
              <button onClick={onCloseConsole} className="text-zinc-550 transition-colors hover:text-rose-500" title="关闭控制台">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div ref={logViewportRef} className="flex-1 space-y-1 overflow-y-auto pr-1 font-mono leading-relaxed select-text">
            {runLogs.length === 0 ? (
              <div className="italic text-zinc-600 select-none">等待工作流运行开始...</div>
            ) : (
              runLogs.map((log, index) => {
                let colorClass = 'text-zinc-300';
                if (log.includes('[SUCCESS]')) colorClass = 'text-emerald-400 font-semibold';
                else if (log.includes('[RUNNING]') || log.includes('[RETRYING]') || log.includes('[PENDING]')) colorClass = 'text-amber-400 font-semibold';
                else if (log.includes('[FAILED]')) colorClass = 'text-rose-400 font-bold';
                else if (log.includes('[CANCELED]')) colorClass = 'text-zinc-500 font-bold';
                else if (log.includes('[SKIPPED]')) colorClass = 'text-zinc-500 font-semibold';
                else if (log.includes('[SYSTEM]')) colorClass = 'text-blue-400 font-bold';
                else if (log.includes('[INFO]')) colorClass = 'text-zinc-450';
                else if (log.includes('[WARN]') || log.includes('[WARNING]')) colorClass = 'text-amber-400';
                else if (log.includes('[ERROR]')) colorClass = 'text-rose-400 font-bold';

                return <div key={index} className={colorClass}>{log}</div>;
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
