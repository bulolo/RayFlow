'use client';

import { useEffect, useRef, useState } from 'react';
import { RefreshCw, Terminal } from 'lucide-react';
import { Button, Modal, Badge, Tooltip } from '@/components/ui';
import { FlinkJobIdLink } from '@/components/data-display/flink-job-id-link';
import { executionStatusTone, schedulerExecutionRunner, schedulerStatusLabel } from '@/features/scheduler/status';
import type { Workflow, WorkflowNode } from '@/features/scheduler/types';
import { formatBackendUtcDateTime, formatBackendUtcDuration } from '@/lib/date';
import type {
  SchedulerExecutionLogResponse,
  SchedulerExecutionResponse,
  SchedulerNodeExecutionResponse,
} from '@/shared/api';

function logColorClass(log: SchedulerExecutionLogResponse) {
  if (log.level === 'ERROR') return 'text-rose-400 font-bold';
  if (log.level === 'WARN' || log.level === 'WARNING') return 'text-amber-400';
  if (log.eventType?.includes('SUCCESS')) return 'text-emerald-400 font-semibold';
  if (log.eventType?.includes('FAILED')) return 'text-rose-400 font-bold';
  return 'text-zinc-300';
}

export function SchedulerExecutionLogsModal({
  detailsError,
  executions,
  loadingDetails,
  loadingExecutions,
  logs,
  nodes,
  onClose,
  onRefresh,
  onSelectExecution,
  open,
  selectedExecutionId,
  workflow,
  workflowNodes,
  jobNamesById,
  jobRuntimeNamesById,
}: {
  detailsError?: string;
  executions: SchedulerExecutionResponse[];
  loadingDetails: boolean;
  loadingExecutions: boolean;
  logs: SchedulerExecutionLogResponse[];
  nodes: SchedulerNodeExecutionResponse[];
  onClose: () => void;
  onRefresh: () => void;
  onSelectExecution: (executionId: number) => void;
  open: boolean;
  selectedExecutionId: number | null;
  workflow: Workflow | null;
  workflowNodes?: WorkflowNode[];
  jobNamesById?: Record<number, string>;
  jobRuntimeNamesById?: Record<number, string>;
}) {
  const selectedExecution = executions.find((execution) => execution.id === selectedExecutionId);
  const splitRef = useRef<HTMLDivElement>(null);
  const [nodePanelRatio, setNodePanelRatio] = useState(34);
  const [resizing, setResizing] = useState(false);
  const definitionNodeByKey = new Map((workflowNodes ?? []).map((node) => [node.id, node]));
  // The API returns nodes in immutable workflow-topology order; preserve it here.
  const orderedNodes = nodes;

  useEffect(() => {
    if (!resizing) return;
    const handleMouseMove = (event: MouseEvent) => {
      const container = splitRef.current;
      if (!container) return;
      const bounds = container.getBoundingClientRect();
      const ratio = ((event.clientY - bounds.top) / bounds.height) * 100;
      setNodePanelRatio(Math.min(70, Math.max(20, ratio)));
    };
    const handleMouseUp = () => setResizing(false);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [resizing]);

  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title={workflow ? `运行日志 - ${workflow.name}` : '运行日志'}
      showSubmit={false}
      cancelLabel="关闭"
      size="fullscreen"
      className="h-[88vh] max-w-[min(1280px,96vw)]"
      headerClassName="px-4 py-3 sm:px-5"
      bodyClassName="overflow-hidden p-0"
    >
      <div className="grid h-full min-h-0 grid-rows-[minmax(0,14rem)_minmax(0,1fr)] md:grid-cols-[300px_minmax(0,1fr)] md:grid-rows-1">
        <aside className="flex min-h-0 flex-col border-b border-border-subtle bg-slate-50/80 md:border-b-0 md:border-r">
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-subtle px-4">
            <div className="text-sm font-bold text-slate-900">执行记录</div>
            <Button onClick={onRefresh} variant="ghost" className="h-8 px-2" disabled={loadingExecutions || !workflow}>
              <RefreshCw className={`h-3.5 w-3.5 ${loadingExecutions ? 'animate-spin' : ''}`} />
              刷新
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {executions.length ? (
              <div className="space-y-2">
                {executions.map((execution) => (
                  <button
                    key={execution.id}
                    type="button"
                    onClick={() => execution.id && onSelectExecution(execution.id)}
                    className={`w-full rounded-lg border p-3 text-left transition-colors ${execution.id === selectedExecutionId ? 'border-primary bg-white shadow-sm' : 'border-border bg-white/70 hover:bg-white'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-slate-400">ID {execution.id ?? '-'}</span>
                      <Badge tone={executionStatusTone(execution.status)} className="font-semibold">
                        {schedulerStatusLabel(execution.status)}
                      </Badge>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-1 text-xs font-medium text-slate-500">
                      <span>触发：{execution.triggerType ?? '-'}</span>
                      <span className="text-right">耗时：{formatBackendUtcDuration(execution.startedAt, execution.finishedAt)}</span>
                      <span className="col-span-2 truncate">开始：{formatBackendUtcDateTime(execution.startedAt)}</span>
                      <span className="col-span-2 truncate">运行人：{schedulerExecutionRunner(execution.triggerType, execution.creatorName)}</span>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border bg-white p-4 text-sm font-medium text-muted-foreground">
                {loadingExecutions ? '正在加载执行记录...' : '暂无执行记录，运行一次工作流后会出现在这里。'}
              </div>
            )}
          </div>
        </aside>

        <section className="flex min-h-0 flex-col bg-white">
          <div className="shrink-0 border-b border-border-subtle px-5 py-3">
            {selectedExecution ? (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-bold text-slate-900">执行详情</span>
                <span className="font-mono text-xs font-semibold text-slate-400">工作流 ID {workflow?.id ?? '-'}</span>
                <span className="font-mono text-xs font-semibold text-slate-400">运行实例 ID {selectedExecution.id}</span>
                <Badge tone={executionStatusTone(selectedExecution.status)} className="font-semibold">
                  {schedulerStatusLabel(selectedExecution.status)}
                </Badge>
                <span className="font-medium text-slate-500">开始：{formatBackendUtcDateTime(selectedExecution.startedAt)}</span>
                <span className="font-medium text-slate-500">结束：{formatBackendUtcDateTime(selectedExecution.finishedAt)}</span>
                <span className="font-medium text-slate-500">耗时：{formatBackendUtcDuration(selectedExecution.startedAt, selectedExecution.finishedAt)}</span>
                <span className="font-medium text-slate-500">运行人：{schedulerExecutionRunner(selectedExecution.triggerType, selectedExecution.creatorName)}</span>
              </div>
            ) : (
              <div className="text-sm font-medium text-muted-foreground">请选择左侧执行记录查看日志。</div>
            )}
            {selectedExecution?.message ? (
              <div className="mt-2 text-sm font-medium text-slate-500">{selectedExecution.message}</div>
            ) : null}
          </div>

          <div
            ref={splitRef}
            style={{ gridTemplateRows: `${nodePanelRatio}% 0.375rem minmax(0, 1fr)` }}
            className={`grid min-h-0 flex-1 ${resizing ? 'select-none' : ''}`}
          >
            <div className="flex min-h-0 flex-col border-b border-border-subtle">
              <div className="flex shrink-0 items-center justify-between px-5 py-3">
                <div className="text-sm font-bold text-slate-900">节点明细</div>
                <Badge tone="neutral" className="text-[10px] font-bold">{nodes.length} 个节点</Badge>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
                {orderedNodes.length ? (
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {orderedNodes.map((node) => {
                      const shellNode = node as typeof node & { nodeType?: string };
                      const jobName = node.jobId ? jobNamesById?.[node.jobId] : undefined;
                      const runtimeName = node.jobId
                        ? jobRuntimeNamesById?.[node.jobId] || definitionNodeByKey.get(node.nodeKey ?? '')?.jobRuntimeName
                        : definitionNodeByKey.get(node.nodeKey ?? '')?.jobRuntimeName;
                      return (
                      <div key={node.id ?? node.nodeKey} className="rounded-lg border border-border bg-slate-50/70 p-3">
                        <div className="flex items-center justify-between gap-2">
                          <Tooltip asChild content={jobName ?? node.nodeKey}><span className="truncate text-xs font-bold text-slate-900">{jobName ?? node.nodeKey ?? '-'}</span></Tooltip>
                          <Badge tone={executionStatusTone(node.status)} className="font-semibold">
                            {schedulerStatusLabel(node.status)}
                          </Badge>
                        </div>
                        {node.nodeKey ? <div className="mt-0.5 truncate font-mono text-[10px] text-slate-400">节点 ID：{definitionNodeByKey.get(node.nodeKey)?.recordId ?? '-'}</div> : null}
                        <div className="mt-2 grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
                          <span>重试</span><span>{node.retryIndex ?? 0}</span>
                          {shellNode.nodeType !== 'SHELL' && shellNode.nodeType !== 'STARROCKS_SQL' ? (
                            <><span>Flink 运行时</span><span className="truncate">{runtimeName ?? '-'}</span></>
                          ) : null}
                          <span>运行时长</span><span>{formatBackendUtcDuration(node.startedAt, node.finishedAt)}</span>
                          <span>开始时间</span><span className="truncate">{formatBackendUtcDateTime(node.startedAt)}</span>
                          <span>结束时间</span><span className="truncate">{formatBackendUtcDateTime(node.finishedAt)}</span>
                        </div>
                        {shellNode.nodeType === 'SHELL' ? (
                          <div className="mt-1 truncate font-mono text-[11px] font-semibold text-slate-500">
                            服务器连接 ID：{(node as typeof node & { serverConnectionId?: number }).serverConnectionId ?? '-'}
                          </div>
                        ) : (
                          <Tooltip asChild content={node.flinkRuntimeJobId || '-'}><div className="mt-1 truncate font-mono text-[11px] font-semibold text-slate-500">
                            Flink Job ID：<FlinkJobIdLink jobId={node.jobId} flinkJobId={node.flinkRuntimeJobId} status={node.status} />
                          </div></Tooltip>
                        )}
                        {node.message ? <Tooltip asChild content={node.message}><div className="mt-1 truncate text-xs text-slate-400">{node.message}</div></Tooltip> : null}
                      </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-border bg-slate-50 p-4 text-sm font-medium text-muted-foreground">
                    {loadingDetails ? '正在加载节点明细...' : '当前执行暂无节点明细。'}
                  </div>
                )}
              </div>
            </div>

            <Tooltip asChild content="拖动调整节点明细和执行日志高度">
              <div
                role="separator"
                aria-label="调整节点明细和执行日志高度"
                aria-valuemin={20}
                aria-valuemax={70}
                aria-valuenow={Math.round(nodePanelRatio)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  setResizing(true);
                }}
                className="group relative z-10 h-1.5 cursor-row-resize border-y border-border-subtle bg-slate-100 hover:bg-primary/20"
              >
                <span className="absolute inset-x-1/2 top-1/2 h-0.5 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-slate-300 group-hover:bg-primary/50" />
              </div>
            </Tooltip>
            <div className="flex min-h-0 flex-col bg-slate-950">
              <div className="flex h-10 shrink-0 items-center gap-2 border-b border-slate-800 px-4 text-xs font-bold text-zinc-400">
                <Terminal className="h-3.5 w-3.5 text-amber-500" />
                执行日志
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-4 font-mono text-xs leading-relaxed">
                {detailsError ? <div className="text-rose-400">{detailsError}</div> : null}
                {!detailsError && loadingDetails ? <div className="text-zinc-500">正在加载日志...</div> : null}
                {!detailsError && !loadingDetails && logs.length === 0 ? <div className="text-zinc-500">当前执行暂无日志。</div> : null}
                {!detailsError && logs.map((log) => {
                  const node = log.nodeKey ? ` [${log.nodeKey}]` : '';
                  const event = log.eventType ? ` ${log.eventType}` : '';
                  return (
                    <div key={log.id ?? `${log.createdAt}-${log.eventType}-${log.message}`} className={logColorClass(log)}>
                      [{formatBackendUtcDateTime(log.createdAt)}] [{log.level ?? 'INFO'}]{node}{event} | {log.message ?? '-'}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
}
