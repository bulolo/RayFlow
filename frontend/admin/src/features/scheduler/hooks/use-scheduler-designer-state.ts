'use client';

import { useState, type RefObject } from 'react';
import type { AtomicSchedulerJob } from '@/features/scheduler/api-adapters';
import { formatSchedulerTime } from '@/features/scheduler/lib/runtime';
import { WORKFLOW_ALERT_EVENTS } from '@/features/scheduler/types';
import type { Workflow, WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';
import { edgeStrategyLabel, nextEdgeStrategy, wouldCauseCycle } from '@/features/scheduler/utils';
import type { SchedulerExecutionResponse } from '@/shared/api';

interface NotificationChannel {
  id?: number;
  name?: string;
  type?: string;
}

interface UseSchedulerDesignerStateOptions {
  canvasRef: RefObject<HTMLDivElement | null>;
  channelsList: NotificationChannel[];
  selectedWorkflow: Workflow | null;
  showToast: (message: string) => void;
}

function alertRuleLabel(rule?: string) {
  const selected = new Set((rule ?? '').split(',').map((item) => item.trim()).filter(Boolean));
  const labels = WORKFLOW_ALERT_EVENTS.filter((event) => selected.has(event.key)).map((event) => event.label);
  return labels.length ? labels.join('、') : '未启用';
}

export function useSchedulerDesignerState({
  canvasRef,
  channelsList,
  selectedWorkflow,
  showToast,
}: UseSchedulerDesignerStateOptions) {
  const [connectingFromId, setConnectingFromId] = useState<string | null>(null);
  const [runConsoleOpen, setRunConsoleOpen] = useState(false);
  const [runLogs, setRunLogs] = useState<string[]>([]);
  const [designerEdges, setDesignerEdges] = useState<WorkflowEdge[]>([]);
  const [designerNodes, setDesignerNodes] = useState<WorkflowNode[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [nodeConfigModalOpen, setNodeConfigModalOpen] = useState(false);
  const [nodeToConfig, setNodeToConfig] = useState<WorkflowNode | null>(null);

  const handleNodeMouseDown = (event: React.MouseEvent, nodeId: string) => {
    event.preventDefault();
    const node = designerNodes.find((item) => item.id === nodeId);
    if (!node) return;

    const startX = event.clientX;
    const startY = event.clientY;
    const initialX = node.x;
    const initialY = node.y;
    const canvasScale = Number(canvasRef.current?.dataset.canvasScale) || 1;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const dx = (moveEvent.clientX - startX) / canvasScale;
      const dy = (moveEvent.clientY - startY) / canvasScale;
      setDesignerNodes((prev) =>
        prev.map((item) =>
          item.id === nodeId ? { ...item, x: Math.max(10, initialX + dx), y: Math.max(10, initialY + dy) } : item,
        ),
      );
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleDragStartFromPool = (event: React.DragEvent, job: AtomicSchedulerJob) => {
    event.dataTransfer.setData('application/json', JSON.stringify(job));
  };

  const handleCanvasDrop = (event: React.DragEvent) => {
    event.preventDefault();
    if (!canvasRef.current) return;

    try {
      const jobDataStr = event.dataTransfer.getData('application/json');
      if (!jobDataStr) return;
      const job = JSON.parse(jobDataStr) as AtomicSchedulerJob;
      const canvas = canvasRef.current;
      const rect = canvas.getBoundingClientRect();
      const scale = Number(canvas.dataset.canvasScale) || 1;
      const offsetX = Number(canvas.dataset.canvasOffsetX) || 0;
      const offsetY = Number(canvas.dataset.canvasOffsetY) || 0;
      const x = Math.max(10, (event.clientX - rect.left - offsetX) / scale - 100);
      const y = Math.max(10, (event.clientY - rect.top - offsetY) / scale - 60);

      const newNode: WorkflowNode = {
        id: String(Date.now()),
        nodeType: job.type === 'SHELL' ? 'SHELL' : job.type === 'STARROCKS_SQL' ? 'STARROCKS_SQL' : 'FLINK',
        jobId: job.id,
        jobRuntimeMode: job.runtimeMode,
        jobRuntimeName: job.runtimeName,
        serverConnectionId: job.serverConnectionId,
        serverConnectionName: job.serverConnectionName,
        starrocksConnectionName: job.starrocksConnectionName,
        jobPublishStatus: job.publishStatus,
        jobLatestVersion: job.latestVersion,
        jobLatestVersionImagePublishStatus: job.latestVersionImagePublishStatus,
        jobName: job.name,
        jobDescription: job.desc,
        type: job.type as WorkflowNode['type'],
        status: 'IDLE',
        duration: '-',
        x,
        y,
        maxRetries: 0,
        retryInterval: 60,
        startDelaySeconds: 0,
        downstreamDelaySeconds: 0,
        timeoutMinutes: job.type === 'SHELL' ? 30 : job.type === 'STARROCKS_SQL' ? 10 : 0,
        onTimeout: job.type === 'SHELL' ? 'KILL_AND_ALARM' : 'ALARM_ONLY',
        executionEnabled: true,
      };

      setDesignerNodes((prev) => [...prev, newNode]);
    } catch {
      showToast('拖入节点失败，请重试');
    }
  };

  const handleAnchorClick = (event: React.MouseEvent, nodeId: string) => {
    event.stopPropagation();
    if (connectingFromId === null) {
      if (designerEdges.some((edge) => edge.from === nodeId)) {
        showToast('输出端已连接，请先删除现有连线后再重新连接');
        return;
      }
      setConnectingFromId(nodeId);
      return;
    }

    if (connectingFromId !== nodeId) {
      if (designerEdges.some((edge) => edge.from === connectingFromId)) {
        showToast('输出端已连接，请先删除现有连线后再重新连接');
        setConnectingFromId(null);
        return;
      }
      if (designerEdges.some((edge) => edge.to === nodeId)) {
        showToast('输入端已连接，请先删除现有连线后再重新连接');
        setConnectingFromId(null);
        return;
      }
      const edgeExists = designerEdges.some((edge) => edge.from === connectingFromId && edge.to === nodeId);
      if (!edgeExists) {
        if (wouldCauseCycle(connectingFromId, nodeId, designerEdges)) {
          showToast('建立依赖失败，检测到循环依赖');
        } else {
          setDesignerEdges((prev) => [...prev, { from: connectingFromId, to: nodeId, strategy: 'WAIT_SUCCESS' }]);
          showToast('已建立节点依赖');
        }
      } else {
        showToast('节点依赖已存在，请先删除连接后再重新连接');
      }
    }

    setConnectingFromId(null);
  };

  const toggleEdgeStrategy = (event: React.MouseEvent, edge: WorkflowEdge) => {
    event.stopPropagation();
    const nextStrategy = nextEdgeStrategy(edge.strategy);
    setDesignerEdges((prev) =>
      prev.map((item) =>
        item.from === edge.from && item.to === edge.to ? { ...item, strategy: nextStrategy } : item,
      ),
    );
    showToast(`依赖条件已切换为：${edgeStrategyLabel(nextStrategy)}`);
  };

  const handleStartRun = (execution?: SchedulerExecutionResponse) => {
    if (!selectedWorkflow || designerNodes.length === 0) return;

    setIsRunning(true);
    setRunConsoleOpen(true);
    setRunLogs([]);
    setDesignerNodes((prev) =>
      prev.map((node) => ({
        ...node,
        status: node.executionEnabled ? 'RUNNING' : 'SKIPPED',
        flinkRuntimeJobId: undefined,
        duration: node.executionEnabled ? '后端执行中' : '禁止执行',
      })),
    );

    const activeVariables = selectedWorkflow.variables ?? [];
    const status = execution?.status ?? 'UNKNOWN';

    setRunLogs((prev) => [...prev, `[${formatSchedulerTime()}] [SYSTEM] 工作流 "${selectedWorkflow.name}" 已提交到后端调度执行器。`]);
    setRunLogs((prev) => [...prev, `[${formatSchedulerTime()}] [SYSTEM] 执行实例: ${execution?.id ?? '-'} | 状态: ${status} | 触发方式: ${execution?.triggerType ?? 'MANUAL'}`]);
    setRunLogs((prev) => [...prev, `[${formatSchedulerTime()}] [SYSTEM] 全局策略 - 拓扑模式: ${selectedWorkflow.executionMode === 'TOPOLOGY' ? '拓扑依赖执行' : '单队列强串行'} | 失败控制: ${selectedWorkflow.failureStrategy === 'BLOCK_ALL' ? '失败阻断' : '忽略失败继续'}`]);

    if (activeVariables.length > 0) {
      setRunLogs((prev) => [...prev, `[${formatSchedulerTime()}] [SYSTEM] [VARIABLES] 本次运行携带 ${activeVariables.length} 个工作流变量。`]);
    }

    if (selectedWorkflow.alertChannelId) {
      const channel = channelsList.find((item) => item.id === selectedWorkflow.alertChannelId);
      setRunLogs((prev) => [...prev, `[${formatSchedulerTime()}] [SYSTEM] [ALARM] 工作流告警: ${channel?.name ?? selectedWorkflow.alertChannelId} | 策略: ${alertRuleLabel(selectedWorkflow.alertRule)}`]);
    }
  };

  return {
    connectingFromId,
    runConsoleOpen,
    runLogs,
    designerEdges,
    designerNodes,
    handleAnchorClick,
    handleCanvasDrop,
    handleDragStartFromPool,
    handleNodeMouseDown,
    handleStartRun,
    isRunning,
    nodeConfigModalOpen,
    nodeToConfig,
    setConnectingFromId,
    setRunConsoleOpen,
    setRunLogs,
    setDesignerEdges,
    setDesignerNodes,
    setIsRunning,
    setNodeConfigModalOpen,
    setNodeToConfig,
    toggleEdgeStrategy,
  };
}
