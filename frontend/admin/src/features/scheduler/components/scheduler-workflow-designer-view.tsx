'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type React from 'react';
import { AlertCircle, ChevronLeft, ChevronRight, ExternalLink, GitBranch, LayoutGrid, Link2, Maximize2, Minus, Plus, Search, Sliders, Terminal, Trash2, X } from 'lucide-react';
import { Badge, Button, Tooltip } from '@/components/ui';
import type { AtomicSchedulerJob } from '@/features/scheduler/api-adapters';
import { schedulerStatusLabel } from '@/features/scheduler/status';
import type { WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';
import { SchedulerRunVersionBadge } from '@/features/scheduler/components/scheduler-run-version-badge';
import { useSchedulerDesignerLayout } from '@/features/scheduler/hooks/use-scheduler-designer-layout';
import { SchedulerJobLink } from './scheduler-job-link';
import { SchedulerJobModeBadge } from './scheduler-job-mode-badge';
import { SchedulerWorkflowSqlValidationTool } from './scheduler-workflow-sql-validation-tool';
import { getFlinkUiUrl } from '@/shared/domain/flink-ui';
import { jobTypeLabel } from '@/shared/domain/job-labels';
import { JobStartupOrderModal } from '@/features/plugins';

const workflowNodeWidth = 256;
const workflowNodeHeight = 164;
const workflowNodeAnchorY = 62;
const defaultNodeMaxRetries = 0;
const defaultNodeRetryInterval = 60;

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
  if (node.startDelaySeconds > 0) {
    badges.push({ label: `延迟启动 ${node.startDelaySeconds}s`, tone: 'neutral' });
  }
  if (node.downstreamDelaySeconds > 0) {
    badges.push({ label: `下游延迟 ${node.downstreamDelaySeconds}s`, tone: 'neutral' });
  }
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

export function WorkflowDesignerView({
  canvasRef,
  atomicJobs,
  workflowVariables,
  connectingFromId,
  runConsoleOpen,
  runLogs,
  designerEdges,
  designerNodes,
  jobKeyword,
  jobsLoading,
  isRunning,
  cancelDisabled,
  onCancelRun,
  onAnchorClick,
  onCanvasClick,
  onCanvasDrop,
  onClearLogs,
  onCloseConsole,
  onDeleteEdge,
  onDeleteNode,
  onDragStartFromPool,
  onJobSearchChange,
  onNodeConfigOpen,
  onNodeMouseDown,
  onAutoLayout,
  onReorderExecutionOrder,
  onToggleEdgeStrategy,
}: {
  atomicJobs: AtomicSchedulerJob[];
  workflowVariables: Record<string, string>;
  canvasRef: React.RefObject<HTMLDivElement | null>;
  connectingFromId: string | null;
  runConsoleOpen: boolean;
  runLogs: string[];
  designerEdges: WorkflowEdge[];
  designerNodes: WorkflowNode[];
  jobKeyword: string;
  jobsLoading: boolean;
  isRunning: boolean;
  cancelDisabled: boolean;
  onCancelRun: () => void;
  onAnchorClick: (event: React.MouseEvent, nodeId: string) => void;
  onCanvasClick: () => void;
  onCanvasDrop: (event: React.DragEvent) => void;
  onClearLogs: () => void;
  onCloseConsole: () => void;
  onDeleteEdge: (edge: WorkflowEdge) => void;
  onDeleteNode: (nodeId: string) => void;
  onDragStartFromPool: (event: React.DragEvent, job: AtomicSchedulerJob) => void;
  onJobSearchChange: (value: string) => void;
  onNodeConfigOpen: (node: WorkflowNode) => void;
  onNodeMouseDown: (event: React.MouseEvent, nodeId: string) => void;
  onAutoLayout: () => void;
  onReorderExecutionOrder: (nodes: WorkflowNode[]) => void;
  onToggleEdgeStrategy: (event: React.MouseEvent, edge: WorkflowEdge) => void;
}) {
  const logViewportRef = useRef<HTMLDivElement>(null);
  const canvasPanRef = useRef({ startX: 0, startY: 0, offsetX: 0, offsetY: 0 });
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [lineageJobId, setLineageJobId] = useState<number | null>(null);
  const [isCanvasPanning, setIsCanvasPanning] = useState(false);
  const [canvasView, setCanvasView] = useState({ scale: 1, x: 0, y: 0 });
  const fitCanvasRef = useRef<() => void>(() => {});
  const previousNodeCountRef = useRef(designerNodes.length);
  const [draggingOrderNodeId, setDraggingOrderNodeId] = useState<string | null>(null);
  const [orderDropTarget, setOrderDropTarget] = useState<{ nodeId: string; placement: 'before' | 'after' } | null>(null);
  const [jobSidebarOpen, setJobSidebarOpen] = useState(true);
  const [orderSidebarOpen, setOrderSidebarOpen] = useState(true);
  const {
    jobSidebarWidth,
    orderSidebarWidth,
    startJobSidebarResize,
    startOrderSidebarResize,
  } = useSchedulerDesignerLayout();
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
      [
        String(job.id),
        job.name,
        job.desc,
        job.type,
        job.flinkJobId,
        job.group,
        job.tags,
        job.publishStatus,
        job.latestVersion,
        job.latestVersionImagePublishStatus,
      ].some((value) => value.toLowerCase().includes(keyword)),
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

  const fitCanvas = useCallback(() => {
    const viewport = canvasRef.current;
    if (!viewport) return;
    const padding = 48;
    const bounds = designerNodes.length > 0
      ? designerNodes.reduce(
          (current, node) => ({
            left: Math.min(current.left, node.x),
            top: Math.min(current.top, node.y),
            right: Math.max(current.right, node.x + workflowNodeWidth),
            bottom: Math.max(current.bottom, node.y + workflowNodeHeight),
          }),
          { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
        )
      : { left: 0, top: 0, right: canvasSize.width, bottom: canvasSize.height };
    const contentWidth = Math.max(1, bounds.right - bounds.left);
    const contentHeight = Math.max(1, bounds.bottom - bounds.top);
    const scale = Math.min(
      1,
      (viewport.clientWidth - padding * 2) / contentWidth,
      (viewport.clientHeight - padding * 2) / contentHeight,
    );
    const safeScale = Math.max(0.1, scale || 1);
    const x = (viewport.clientWidth - contentWidth * safeScale) / 2 - bounds.left * safeScale;
    const y = (viewport.clientHeight - contentHeight * safeScale) / 2 - bounds.top * safeScale;
    setCanvasView({ scale: safeScale, x, y });
  }, [canvasRef, canvasSize.height, canvasSize.width, designerNodes]);

  useEffect(() => {
    fitCanvasRef.current = fitCanvas;
  }, [fitCanvas]);

  const changeCanvasZoom = (nextScale: number, anchorX?: number, anchorY?: number) => {
    setCanvasView((view) => {
      const scale = Math.min(2, Math.max(0.25, nextScale));
      const viewport = canvasRef.current;
      const zoomAnchorX = anchorX ?? (viewport?.clientWidth ?? 0) / 2;
      const zoomAnchorY = anchorY ?? (viewport?.clientHeight ?? 0) / 2;
      const worldX = (zoomAnchorX - view.x) / view.scale;
      const worldY = (zoomAnchorY - view.y) / view.scale;
      return { scale, x: zoomAnchorX - worldX * scale, y: zoomAnchorY - worldY * scale };
    });
  };

  const handleCanvasWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const factor = Math.exp(-event.deltaY * 0.001);
    changeCanvasZoom(canvasView.scale * factor, event.clientX - rect.left, event.clientY - rect.top);
  };

  const handleCanvasKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      changeCanvasZoom(canvasView.scale + 0.1);
    } else if (event.key === '-') {
      event.preventDefault();
      changeCanvasZoom(canvasView.scale - 0.1);
    } else if (event.key === '0') {
      event.preventDefault();
      fitCanvas();
    }
  };

  useEffect(() => {
    const viewport = canvasRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(() => fitCanvasRef.current());
    observer.observe(viewport);
    fitCanvasRef.current();
    return () => observer.disconnect();
  }, [canvasRef]);

  useEffect(() => {
    if (previousNodeCountRef.current === 0 && designerNodes.length > 0) fitCanvasRef.current();
    previousNodeCountRef.current = designerNodes.length;
  }, [designerNodes.length]);

  useEffect(() => {
    const viewport = canvasRef.current;
    if (!viewport) return;
    viewport.dataset.canvasScale = String(canvasView.scale);
    viewport.dataset.canvasOffsetX = String(canvasView.x);
    viewport.dataset.canvasOffsetY = String(canvasView.y);
  }, [canvasRef, canvasView]);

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
      setCanvasView((view) => ({ ...view, x: canvasPanRef.current.offsetX + deltaX, y: canvasPanRef.current.offsetY + deltaY }));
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
    if (event.button !== 0 || (event.target !== event.currentTarget && (event.target as HTMLElement).dataset.canvasPlane !== 'true')) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvasPanRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      offsetX: canvasView.x,
      offsetY: canvasView.y,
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
    setCanvasView((view) => ({
      ...view,
      x: canvas.clientWidth / 2 - (node.x + workflowNodeWidth / 2) * view.scale,
      y: canvas.clientHeight / 2 - (node.y + workflowNodeHeight / 2) * view.scale,
    }));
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
  return (
    <>
    <div className="flex h-full min-h-0 flex-col">
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:flex lg:gap-0">
        {jobSidebarOpen ? (
          <div
            className="flex min-h-0 w-full shrink-0 flex-col rounded-xl border border-border-subtle bg-white shadow-card lg:w-[var(--scheduler-job-sidebar-width)]"
            style={{ '--scheduler-job-sidebar-width': `${jobSidebarWidth}px` } as React.CSSProperties}
          >
            <div className="border-b border-border-subtle px-3 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="block text-xs font-bold text-foreground">创建任务节点</span>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">拖入 Flink SQL、Flink JAR、StarRocks SQL 或 Shell 作业；发布或运行工作流前需先发布对应作业。</p>
                </div>
                <Tooltip asChild content="收起可编排作业"><button
                  type="button"
                  onClick={() => setJobSidebarOpen(false)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-slate-100 hover:text-foreground"

                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button></Tooltip>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 flex-col p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={jobKeyword}
                  onChange={(event) => onJobSearchChange(event.target.value)}
                  placeholder="搜索作业名称、描述或 ID"
                  className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-xs font-medium placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>
              {jobsLoading ? (
                <div className="mt-2 text-[11px] font-medium text-muted-foreground">正在搜索可编排作业...</div>
              ) : null}
              <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1 select-none">
                {filteredAtomicJobs.length ? filteredAtomicJobs.map((job) => (
                  <div
                    key={job.id}
                    draggable={!isRunning}
                    onDragStart={(event) => onDragStartFromPool(event, job)}
                    className={`group flex min-w-0 w-full flex-col gap-1 rounded-lg border border-border bg-zinc-50/50 p-3 transition-all ${isRunning ? 'cursor-not-allowed opacity-50' : 'cursor-grab shadow-sm hover:-translate-y-0.5 hover:border-primary/20 hover:bg-white hover:shadow-md active:cursor-grabbing'}`}
                  >
                    <div className="flex min-w-0 w-full items-center gap-2">
                      <span className={`flex w-[88px] shrink-0 items-center justify-center whitespace-nowrap rounded px-1 py-1 text-[9px] font-bold leading-none ${job.type === 'SQL' ? 'border border-blue-100 bg-blue-50 text-blue-600' : job.type === 'JAR' ? 'border border-amber-100 bg-amber-50 text-amber-600' : job.type === 'STARROCKS_SQL' ? 'border border-sky-100 bg-sky-50 text-sky-700' : 'border border-amber-100 bg-amber-50 text-amber-600'}`}>{jobTypeLabel(job.type)}</span>
                      <Tooltip asChild content={job.name}><span className="flex-1 truncate text-xs font-semibold text-foreground transition-colors group-hover:text-primary">{job.name}</span></Tooltip>
                      <SchedulerRunVersionBadge
                        className="px-1.5 py-0.5"
                        publishStatus={job.publishStatus}
                        latestVersion={job.latestVersion}
                        latestVersionImagePublishStatus={job.latestVersionImagePublishStatus}
                      />
                    </div>
                    {job.desc ? (
                      <Tooltip asChild content={job.desc}><span className="block w-full truncate pl-24 text-xs text-muted-foreground">{job.desc}</span></Tooltip>
                    ) : null}
                  </div>
                )) : (
                  <div className="rounded-lg border border-dashed border-border bg-slate-50/70 p-4 text-center text-xs font-medium text-muted-foreground">
                    {atomicJobs.length
                      ? '未找到匹配的作业。'
                      : '暂无可用作业，请先到运维开发创建 Flink SQL、Flink JAR、StarRocks SQL 或 Shell 作业。'}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="hidden min-h-0 w-10 shrink-0 rounded-xl border border-border-subtle bg-white shadow-card lg:flex">
            <Tooltip asChild content="展开可编排作业"><button
              type="button"
              onClick={() => setJobSidebarOpen(true)}
              className="flex h-full w-full flex-col items-center gap-2 px-2 py-3 text-muted-foreground transition-colors hover:bg-slate-50 hover:text-primary"

            >
              <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              <span className="text-[10px] font-bold tracking-wider [writing-mode:vertical-rl]">可编排作业</span>
            </button></Tooltip>
          </div>
        )}

        {jobSidebarOpen ? (
          <Tooltip content="拖动调整可编排作业宽度" side="right" className="hidden w-2 shrink-0 self-stretch lg:block">
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整可编排作业宽度"
              onMouseDown={startJobSidebarResize}
              className="h-full w-full cursor-col-resize bg-zinc-100 transition hover:bg-primary/20"
            />
          </Tooltip>
        ) : null}

        <div className="flex min-h-0 min-w-0 flex-1 flex-col rounded-xl border border-border-subtle bg-white shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-zinc-50/50 px-4 py-3 backdrop-blur-sm">
            <span className="text-xs font-bold text-foreground">DAG 可视化拓扑连线画布</span>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="hidden text-xs font-medium text-muted-foreground 2xl:inline">双击节点可配置执行状态、重试和超时策略</span>
              <SchedulerWorkflowSqlValidationTool nodes={designerNodes} isRunning={isRunning} variables={workflowVariables} />
              <Tooltip asChild content={isRunning ? '取消当前工作流运行；未运行的节点会跳过' : '当前没有运行中的工作流'}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onCancelRun}
                  disabled={!isRunning || cancelDisabled}
                  className="h-7 gap-1.5 border-rose-200 px-2 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <X className="h-3.5 w-3.5" />
                  取消运行
                </Button>
              </Tooltip>
              <Tooltip asChild content={isRunning ? '运行中不可整理节点' : '按依赖关系自动整理节点位置'}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onAutoLayout}
                  disabled={isRunning || designerNodes.length < 2}
                  className="h-7 gap-1.5 px-2 text-[11px] font-semibold"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  一键整理
                </Button>
              </Tooltip>
              <div className="flex items-center gap-1 rounded-md border border-border bg-white px-1">
                <Tooltip asChild content="缩小画布"><Button type="button" variant="ghost" size="sm" onClick={() => changeCanvasZoom(canvasView.scale - 0.1)} className="h-7 w-7 p-0" aria-label="缩小画布"><Minus className="h-3.5 w-3.5" /></Button></Tooltip>
                <Tooltip asChild content="快捷键：+ 放大，- 缩小，0 适配视图；鼠标位于画布时滚轮缩放"><span className="w-10 text-center text-[10px] tabular-nums text-muted-foreground">{Math.round(canvasView.scale * 100)}%</span></Tooltip>
                <Tooltip asChild content="放大画布"><Button type="button" variant="ghost" size="sm" onClick={() => changeCanvasZoom(canvasView.scale + 0.1)} className="h-7 w-7 p-0" aria-label="放大画布"><Plus className="h-3.5 w-3.5" /></Button></Tooltip>
                <Tooltip asChild content="适配视图"><Button type="button" variant="ghost" size="sm" onClick={fitCanvas} className="h-7 w-7 p-0" aria-label="适配视图"><Maximize2 className="h-3.5 w-3.5" /></Button></Tooltip>
              </div>
            </div>
          </div>
          <div className="flex min-h-0 flex-1">
          <div ref={canvasRef} tabIndex={0} onKeyDown={handleCanvasKeyDown} onWheel={handleCanvasWheel} onDragOver={(event) => event.preventDefault()} onDrop={isRunning ? undefined : onCanvasDrop} className={`data-stream-bg relative flex-1 overflow-hidden bg-slate-50/20 select-none outline-none ${isCanvasPanning ? 'cursor-grabbing' : 'cursor-grab'}`} onClick={onCanvasClick} onMouseDown={startCanvasPan}>
            <div data-canvas-plane="true" className="absolute left-0 top-0" style={{ width: `${canvasSize.width}px`, height: `${canvasSize.height}px`, transform: `translate(${canvasView.x}px, ${canvasView.y}px) scale(${canvasView.scale})`, transformOrigin: 'top left' }}>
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
                const jobDescription = node.jobDescription ?? (node.jobId ? jobDescriptionById.get(node.jobId) : '') ?? '';
                const executionTarget = node.nodeType === 'FLINK'
                  ? { label: '运行时', name: node.jobRuntimeName }
                  : node.nodeType === 'SHELL'
                    ? { label: '执行配置', name: 'Shell 作业最新发布版本' }
                    : { label: '连接', name: node.starrocksConnectionName };
                const runtimeBadges = nodeRuntimeBadges(node);
                const flinkUiUrl = node.nodeType === 'FLINK' && node.status === 'RUNNING' && node.jobId && node.flinkRuntimeJobId
                  ? getFlinkUiUrl('', { id: node.jobId, flinkJobId: node.flinkRuntimeJobId, status: node.status })
                  : null;
                return (
                <Tooltip key={node.id} asChild content={node.executionEnabled ? '双击配置节点级调度属性' : '此节点已禁止执行，运行时会自动跳过'}><div
                  data-workflow-node-id={node.id}
                  style={{ left: `${node.x}px`, top: `${node.y}px` }}
                  onDoubleClick={() => !isRunning && onNodeConfigOpen(node)}
                  className={`group absolute z-10 flex min-h-[164px] w-64 cursor-pointer flex-col gap-2.5 rounded-xl border bg-white p-3.5 shadow-sm transition-all select-none ${!node.executionEnabled ? 'border-dashed border-amber-300 bg-amber-50/45 opacity-90' : node.status === 'SUCCESS' ? 'border-emerald-300 ring-2 ring-emerald-500/10' : node.status === 'RUNNING' ? 'animate-pulse border-amber-300 ring-2 ring-amber-500/10 shadow-[0_4px_12px_rgba(245,158,11,0.15)]' : node.status === 'FAILED' ? 'border-rose-300 ring-2 ring-rose-500/10' : node.status === 'PENDING' ? 'border-border bg-zinc-50 opacity-60' : 'hover:border-primary/25 hover:shadow-md'} ${focusedNodeId === node.id ? 'border-primary shadow-[0_0_0_2px_rgba(59,130,246,0.18),0_10px_22px_rgba(15,23,42,0.10)]' : ''}`}

                >
                  <div onMouseDown={(event) => !isRunning && onNodeMouseDown(event, node.id)} className={`flex w-full items-center justify-between gap-2 border-b border-border-subtle pb-2 ${isRunning ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'}`}>
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <Tooltip asChild content={`节点标识: ${node.id}${node.recordId ? ` · 数据库 ID: ${node.recordId}` : ' · 新节点保存后生成数据库 ID'}`}><span className={`inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-md px-1.5 text-[10px] font-bold leading-none ${node.executionEnabled ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100' : 'bg-amber-100 text-amber-800 ring-1 ring-amber-200'}`}>
                        {node.recordId != null ? `节点 ID ${node.recordId}` : '节点未保存'}{!node.executionEnabled ? ' · 禁用' : ''}
                      </span></Tooltip>

                    </div>
                    <span className={`inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[10px] font-bold leading-none ${node.status === 'SUCCESS' ? 'bg-emerald-50 text-emerald-600' : node.status === 'RUNNING' ? 'bg-amber-50 text-amber-600' : node.status === 'FAILED' ? 'bg-rose-50 text-rose-600' : 'bg-slate-50 text-muted-foreground/70'}`}>
                      {node.status === 'RUNNING' && <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />}
                      {node.status === 'SUCCESS' && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                      {node.status === 'FAILED' && <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-ping" />}
                      {schedulerStatusLabel(node.status)}
                    </span>
                  </div>
                  <div className="flex min-h-0 flex-1 flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <Tooltip asChild content={node.nodeType === 'SHELL' ? `绑定作业 ID: ${node.jobId ?? '-'}` : `绑定作业 ID: ${node.jobId || '-'}`}><span className="inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-md bg-blue-50 px-1.5 text-[10px] font-bold leading-none text-blue-600 ring-1 ring-blue-100">
                        作业 ID {node.jobId || '-'}
                      </span></Tooltip>
                      <span className={`inline-flex h-5 items-center whitespace-nowrap rounded-md px-1.5 text-[10px] font-bold leading-none ${node.type === 'SQL' || node.type === 'STARROCKS_SQL' ? 'border border-blue-100 bg-blue-50 text-blue-600' : 'border border-amber-100 bg-amber-50 text-amber-600'}`}>{node.type === 'SQL' ? 'Flink SQL' : node.type === 'JAR' ? 'Flink JAR' : node.type === 'STARROCKS_SQL' ? 'StarRocks SQL' : 'Shell'}</span>
                      {node.nodeType === 'FLINK' ? <SchedulerJobModeBadge mode={node.jobRuntimeMode} /> : null}
                    </div>
                    <Tooltip asChild content={`${node.nodeType === 'STARROCKS_SQL' ? 'StarRocks 连接' : executionTarget.label}：${executionTarget.name || '未绑定'}`}>
                      <div className="inline-flex min-w-0 max-w-full self-start items-center gap-1 rounded-md bg-violet-50 px-2 py-1 text-[11px] font-semibold leading-4 text-violet-700 ring-1 ring-violet-100">
                        <span className="shrink-0">{executionTarget.label}</span>
                        <span className="max-w-[150px] truncate">{executionTarget.name || '未绑定'}</span>
                      </div>
                    </Tooltip>
                    <div className="min-h-10">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Tooltip asChild content={node.jobName}><div className="min-w-0 flex-1 truncate text-sm font-bold leading-5 text-foreground">{node.jobName}</div></Tooltip>
                        {node.nodeType !== 'SHELL' ? <SchedulerRunVersionBadge
                          className="h-5 px-1.5 py-0 leading-none"
                          publishStatus={node.jobPublishStatus}
                          latestVersion={node.jobLatestVersion}
                          latestVersionImagePublishStatus={node.jobLatestVersionImagePublishStatus}
                        /> : null}
                      </div>
                      {jobDescription ? (
                        <Tooltip asChild content={jobDescription}><div className="mt-1 line-clamp-2 break-words text-xs font-medium leading-[18px] text-muted-foreground">
                          {jobDescription}
                        </div></Tooltip>
                      ) : null}
                    </div>
                    {runtimeBadges.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {runtimeBadges.map((badge) => (
                          <span
                            key={badge.label}
                            className={`inline-flex h-5 items-center whitespace-nowrap rounded px-1.5 text-[10px] font-bold leading-none ${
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
                    <div className="mt-auto flex items-center justify-between gap-2 border-t border-border-subtle pt-1.5">
                      <div className="flex min-w-0 items-center gap-2 text-[10px] font-semibold text-muted-foreground">
                        <Tooltip asChild content={hasIncomingEdge ? '已有上游输入' : '暂无上游输入'}><span className={`inline-flex items-center gap-1 ${hasIncomingEdge ? 'text-primary' : 'text-muted-foreground/45'}`}>
                          <span className="h-1.5 w-1.5 rounded-full bg-current" />
                          入
                        </span></Tooltip>
                        <Tooltip asChild content={hasOutgoingEdge ? '已有下游输出' : '暂无下游输出'}><span className={`inline-flex items-center gap-1 ${hasOutgoingEdge ? 'text-primary' : 'text-muted-foreground/45'}`}>
                          <span className="h-1.5 w-1.5 rounded-full bg-current" />
                          出
                        </span></Tooltip>
                        <span className="truncate">{node.executionEnabled ? `耗时 ${node.duration}` : '运行时跳过'}</span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <SchedulerJobLink jobId={node.jobId} />
                        <Tooltip asChild content="打开该作业的血缘窗口"><button
                          type="button"
                          disabled={!node.jobId}
                          onMouseDown={(event) => event.stopPropagation()}
                          onClick={(event) => {
                            event.stopPropagation();
                            if (node.jobId) setLineageJobId(node.jobId);
                          }}
                          aria-label={`查看作业 ${node.jobName} 的血缘`}
                          className="flex h-6 w-6 items-center justify-center rounded-md text-violet-600 transition-colors hover:bg-violet-50 disabled:cursor-not-allowed disabled:opacity-30"
                        ><GitBranch className="h-3.5 w-3.5" /></button></Tooltip>
                        {flinkUiUrl ? (
                          <Tooltip asChild content="打开 Flink UI"><a
                            href={flinkUiUrl}
                            target="_blank"
                            rel="noreferrer"
                            onMouseDown={(event) => event.stopPropagation()}
                            onClick={(event) => event.stopPropagation()}
                            className="flex h-6 w-6 items-center justify-center rounded-md text-primary transition-colors hover:bg-primary/8"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a></Tooltip>
                        ) : null}
                        <Tooltip asChild content="编辑运行策略"><button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            if (!isRunning) onNodeConfigOpen(node);
                          }}
                          disabled={isRunning}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground/60 transition-colors hover:bg-primary/8 hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Sliders className="h-3.5 w-3.5" />
                        </button></Tooltip>
                      </div>
                    </div>
                  </div>
                  {!isRunning ? (
                    <>
                      <Tooltip asChild content={inputAnchorTitle}><div
                        onClick={(event) => {
                          event.stopPropagation();
                          if (!inputLocked) onAnchorClick(event, node.id);
                        }}
                        className={`absolute -left-1.5 top-[56px] flex h-3.5 w-3.5 items-center justify-center rounded-full border bg-white shadow-sm transition-colors ${inputLocked ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-300' : connectingFromId !== null && connectingFromId !== node.id ? 'cursor-crosshair border-primary bg-primary/10 text-primary hover:bg-primary hover:text-white' : 'cursor-crosshair border-border text-muted-foreground/60 hover:border-primary'}`}

                      >
                        <div className="h-1.5 w-1.5 rounded-full bg-current" />
                      </div></Tooltip>
                      <Tooltip asChild content={outputAnchorTitle}><div
                        onClick={(event) => {
                          event.stopPropagation();
                          if (!outputLocked) onAnchorClick(event, node.id);
                        }}
                        className={`absolute -right-1.5 top-[56px] flex h-3.5 w-3.5 items-center justify-center rounded-full border bg-white shadow-sm transition-colors ${outputLocked ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-300' : connectingFromId === node.id ? 'cursor-crosshair border-primary bg-primary text-white' : 'cursor-crosshair border-border text-muted-foreground/60 hover:border-primary'}`}

                      >
                        <Link2 className="h-2 w-2" />
                      </div></Tooltip>
                    </>
                  ) : null}
                  {!isRunning ? (
                    <Tooltip asChild content="从工作流中删除此任务"><button onClick={(event) => { event.stopPropagation(); onDeleteNode(node.id); }} className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-white text-muted-foreground shadow-sm transition-opacity hover:border-rose-200 hover:text-rose-600">
                      <Trash2 className="h-3 w-3" />
                    </button></Tooltip>
                  ) : null}
                </div></Tooltip>
                );
              })}
              <div
                className="pointer-events-none absolute inset-0 z-20"
                style={{ width: `${canvasSize.width}px`, height: `${canvasSize.height}px` }}
              >
                {designerEdges.map((edge, index) => {
                  const fromNode = designerNodeById.get(edge.from);
                  const toNode = designerNodeById.get(edge.to);
                  if (!fromNode || !toNode) return null;
                  const startX = fromNode.x + workflowNodeWidth;
                  const startY = fromNode.y + workflowNodeAnchorY;
                  const endX = toNode.x;
                  const endY = toNode.y + workflowNodeAnchorY;

                  return (
                    <div
                      key={`${edge.from}-${edge.to}-${index}`}
                      onMouseDown={(event) => event.stopPropagation()}
                      style={{ left: `${(startX + endX) / 2}px`, top: `${(startY + endY) / 2}px` }}
                      className="pointer-events-auto absolute z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-lg border border-border bg-white px-2 py-1 shadow-md select-none"
                    >
                      <Tooltip asChild content="点击切换依赖执行策略"><button onClick={(event) => !isRunning && onToggleEdgeStrategy(event, edge)} disabled={isRunning} className={`text-xs font-bold disabled:opacity-75 ${edge.strategy === 'WAIT_SUCCESS' ? 'text-emerald-600' : edge.strategy === 'WAIT_FAILED' ? 'text-rose-600' : 'text-blue-600'}`}>
                        {edge.strategy === 'WAIT_SUCCESS' ? '成功/跳过触发' : edge.strategy === 'WAIT_FAILED' ? '失败触发' : '结束触发'}
                      </button></Tooltip>
                      <div className="h-3 w-px bg-border" />
                      <Tooltip asChild content="断开此依赖线"><button onClick={(event) => { event.stopPropagation(); onDeleteEdge(edge); }} disabled={isRunning} className="flex h-3.5 w-3.5 items-center justify-center rounded-full text-muted-foreground/60 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30">
                        <Trash2 className="h-2.5 w-2.5" />
                      </button></Tooltip>
                    </div>
                  );
                })}
              </div>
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
          <Tooltip content="拖动调整节点顺序宽度" side="left" className="hidden w-2 shrink-0 self-stretch xl:block">
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整节点顺序宽度"
              onMouseDown={startOrderSidebarResize}
              className="h-full w-full cursor-col-resize bg-zinc-100 transition hover:bg-primary/20"
            />
          </Tooltip>
        ) : null}
        {orderSidebarOpen ? (
          <aside
            className="hidden min-h-0 w-full shrink-0 flex-col rounded-xl border border-border-subtle bg-white shadow-card xl:flex xl:w-[var(--scheduler-order-sidebar-width)]"
            style={{ '--scheduler-order-sidebar-width': `${orderSidebarWidth}px` } as React.CSSProperties}
          >
            <div className="border-b border-border-subtle px-3 py-3">
              <div className="flex items-center justify-between gap-2">
                <Tooltip asChild content="收起节点顺序"><button
                  type="button"
                  onClick={() => setOrderSidebarOpen(false)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-slate-100 hover:text-foreground"

                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button></Tooltip>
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
                      <Tooltip key={node.id} asChild content={canReorderExecutionOrder ? node.jobName : `${node.jobName}，非线性 DAG 不支持在顺序列表中拖拽改依赖`}><button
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
                            <span className="rounded bg-slate-100 px-1 py-0.5 text-slate-500">ID {node.recordId ?? '未保存'}</span>
                            <span className={`rounded px-1 py-0.5 ${node.type === 'SQL' ? 'bg-blue-50 text-blue-600' : 'bg-amber-50 text-amber-600'}`}>{node.type}</span>
                            {!node.executionEnabled ? <span className="rounded bg-amber-50 px-1 py-0.5 text-amber-700">禁用</span> : null}
                            <span className={hasIncomingEdge ? 'text-primary' : 'text-muted-foreground/45'}>入</span>
                            <span className={hasOutgoingEdge ? 'text-primary' : 'text-muted-foreground/45'}>出</span>
                          </span>
                        </span>
                        {orderDropTarget?.nodeId === node.id && orderDropTarget.placement === 'after' ? (
                          <span className="pointer-events-none absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-primary shadow-[0_0_0_2px_rgba(59,130,246,0.12)]" />
                        ) : null}
                      </button></Tooltip>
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
          <aside className="hidden min-h-0 w-10 shrink-0 rounded-xl border border-border-subtle bg-white shadow-card xl:flex">
            <Tooltip asChild content="展开节点顺序"><button
              type="button"
              onClick={() => setOrderSidebarOpen(true)}
              className="flex h-full w-full flex-col items-center gap-2 px-2 py-3 text-muted-foreground transition-colors hover:bg-slate-50 hover:text-primary"

            >
              <ChevronLeft className="h-3.5 w-3.5 shrink-0" />
              <span className="text-[10px] font-bold tracking-wider [writing-mode:vertical-rl]">节点顺序</span>
            </button></Tooltip>
          </aside>
        )}
      </div>

      {runConsoleOpen ? (
        <div className="fixed bottom-5 right-5 z-50 flex h-[min(20rem,calc(100vh-7rem))] w-[min(46rem,calc(100vw-2.5rem))] flex-col rounded-xl border border-slate-800 bg-slate-950 p-4 font-mono text-xs text-zinc-300 shadow-2xl animate-in slide-in-from-bottom-6 duration-300">
          <div className="mb-2 flex shrink-0 items-center justify-between border-b border-slate-800 pb-2 select-none">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 shrink-0 text-amber-500" />
              <span className="font-bold text-zinc-400">工作流运行日志</span>
              {isRunning ? (
                <span className="inline-flex items-center gap-1 rounded border border-amber-800 bg-amber-950/80 px-1.5 py-0.2 text-xs font-bold text-amber-400 animate-pulse">运行中</span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded border border-emerald-800 bg-emerald-950/80 px-1.5 py-0.2 text-xs font-bold text-emerald-400">已完成</span>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button onClick={onClearLogs} className="text-zinc-550 transition-colors hover:text-zinc-300">清空日志</button>
              <Tooltip asChild content="关闭控制台"><button onClick={onCloseConsole} className="text-zinc-550 transition-colors hover:text-rose-500">
                <X className="h-3.5 w-3.5" />
              </button></Tooltip>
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
    <JobStartupOrderModal
      key={`lineage:${lineageJobId ?? 'closed'}`}
      open={lineageJobId !== null}
      initialJobId={lineageJobId}
      onOpenChange={(open) => {
        if (!open) setLineageJobId(null);
      }}
    />
    </>
  );
}
