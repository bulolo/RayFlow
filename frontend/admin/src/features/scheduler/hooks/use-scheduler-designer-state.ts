'use client';

import { useState, type RefObject } from 'react';
import type { AtomicSchedulerJob } from '@/features/scheduler/api-adapters';
import type { VersionSnapshot, Workflow, WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';
import { edgeStrategyLabel, nextEdgeStrategy, wouldCauseCycle } from '@/features/scheduler/utils';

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

function formatTime() {
  return new Date().toTimeString().split(' ')[0];
}

export function useSchedulerDesignerState({
  canvasRef,
  channelsList,
  selectedWorkflow,
  showToast,
}: UseSchedulerDesignerStateOptions) {
  const [connectingFromId, setConnectingFromId] = useState<string | null>(null);
  const [debugConsoleOpen, setDebugConsoleOpen] = useState(false);
  const [debugLogs, setDebugLogs] = useState<string[]>([]);
  const [designerEdges, setDesignerEdges] = useState<WorkflowEdge[]>([]);
  const [designerNodes, setDesignerNodes] = useState<WorkflowNode[]>([]);
  const [isDebugging, setIsDebugging] = useState(false);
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

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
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
      const rect = canvasRef.current.getBoundingClientRect();
      const x = Math.max(10, event.clientX - rect.left - 100);
      const y = Math.max(10, event.clientY - rect.top - 60);

      const newNode: WorkflowNode = {
        id: String(Date.now()),
        flinkJobId: job.id,
        jobName: job.name,
        type: job.type as WorkflowNode['type'],
        status: 'IDLE',
        duration: '-',
        x,
        y,
        maxRetries: 3,
        retryInterval: 60,
        timeoutMinutes: 0,
        onTimeout: 'ALARM_ONLY',
      };

      setDesignerNodes((prev) => [...prev, newNode]);
    } catch {
      showToast('拖入节点失败，请重试');
    }
  };

  const handleAnchorClick = (event: React.MouseEvent, nodeId: string) => {
    event.stopPropagation();
    if (connectingFromId === null) {
      setConnectingFromId(nodeId);
      return;
    }

    if (connectingFromId !== nodeId) {
      const edgeExists = designerEdges.some((edge) => edge.from === connectingFromId && edge.to === nodeId);
      if (!edgeExists) {
        if (wouldCauseCycle(connectingFromId, nodeId, designerEdges)) {
          showToast('建立依赖失败，检测到循环依赖');
        } else {
          setDesignerEdges((prev) => [...prev, { from: connectingFromId, to: nodeId, strategy: 'WAIT_SUCCESS' }]);
          showToast('已建立节点依赖');
        }
      }
    }

    setConnectingFromId(null);
  };

  const handleSaveNodeConfig = () => {
    if (!nodeToConfig) return;
    setDesignerNodes((prev) => prev.map((node) => (node.id === nodeToConfig.id ? { ...nodeToConfig } : node)));
    setNodeConfigModalOpen(false);
    showToast(`已应用节点「${nodeToConfig.jobName}」的重试与超时策略`);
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

  const handleStartDebug = () => {
    if (!selectedWorkflow || designerNodes.length === 0) return;

    setIsDebugging(true);
    setDebugConsoleOpen(true);
    setDebugLogs([]);
    setDesignerNodes((prev) => prev.map((node) => ({ ...node, status: 'PENDING', duration: '等待中' })));

    const activeVariables = selectedWorkflow.variables ?? [];
    const logsTimeline = [
      {
        delay: 500,
        action: () => {
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] 开始对工作流 "${selectedWorkflow.name}" 进行全拓扑调度运行模拟...`]);
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] 全局策略 - 拓扑模式: ${selectedWorkflow.executionMode === 'TOPOLOGY' ? '拓扑分流并行' : '单队列强串行'} | 失败控制: ${selectedWorkflow.failureStrategy === 'BLOCK_ALL' ? '失败强阻断 (BLOCK)' : '忽略失败继续 (CONTINUE)'}`]);

          if (activeVariables.length > 0) {
            setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] [VARIABLES] 正在对工作流运行时参数进行上下文插值编译：`]);
            activeVariables.forEach((variable) => {
              let translatedVal = variable.value;
              if (variable.key === 'dt') translatedVal = '2026-06-29';
              if (variable.key === 'audit_month') translatedVal = '2026-05';
              setDebugLogs((prev) => [...prev, `    ├─ 变量插值: \${${variable.key}} => "${translatedVal}" (表达式: ${variable.value})`]);
            });
          }

          if (selectedWorkflow.alertChannelId) {
            const channel = channelsList.find((item) => item.id === selectedWorkflow.alertChannelId);
            if (channel) {
              setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] [ALARM] 告警网关就绪 - 已成功读取系统设置并绑定通道: "${channel.name}" [协议: ${channel.type?.toUpperCase() ?? 'UNKNOWN'}]`]);
            } else {
              setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] [ALARM] 告警网关就绪 - 绑定通道 ID: ${selectedWorkflow.alertChannelId} (通道未启用)`]);
            }
          } else {
            setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] [ALARM] [WARNING] 当前工作流未绑定任何系统告警渠道，运行异常时将仅在平台本地记录！`]);
          }
        },
      },
      {
        delay: 2200,
        action: () => {
          const node1 = designerNodes[0];
          const maxRet = node1?.maxRetries ?? 3;
          setDesignerNodes((prev) => prev.map((node) => (node.id === node1?.id ? { ...node, status: 'RUNNING', duration: '正在执行...' } : node)));
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [${node1?.jobName ?? 'node'}] [INFO] 已创建后端调度运行实例，执行引擎待接入。`]);
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [${node1?.jobName ?? 'node'}] [INFO] 重试策略: 最大重试 ${maxRet} 次, 间隔 ${node1?.retryInterval ?? 60}s`]);
        },
      },
      {
        delay: 4500,
        action: () => {
          const first = designerNodes[0];
          const second = designerNodes[1];
          setDesignerNodes((prev) => prev.map((node) => (node.id === first?.id ? { ...node, status: 'SUCCESS', duration: '1.8s' } : node)));
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [${first?.jobName ?? 'node'}] [SUCCESS] 调试模拟节点完成。`]);
          if (second) {
            setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] 检测到下游依赖，正在拉起节点: ${second.jobName} ...`]);
            setDesignerNodes((prev) => prev.map((node) => (node.id === second.id ? { ...node, status: 'RUNNING', duration: '正在执行...' } : node)));
          }
        },
      },
      {
        delay: 6500,
        action: () => {
          const node2 = designerNodes[1];
          if (node2) {
            setDebugLogs((prev) => [...prev, `[${formatTime()}] [${node2.jobName}] [INFO] 调试模拟执行中，限时: ${node2.timeoutMinutes ?? 0} 分钟`]);
          }
        },
      },
      {
        delay: 8500,
        action: () => {
          const second = designerNodes[1];
          const third = designerNodes[2];
          if (second) {
            setDesignerNodes((prev) => prev.map((node) => (node.id === second.id ? { ...node, status: 'SUCCESS', duration: '2.1s' } : node)));
            setDebugLogs((prev) => [...prev, `[${formatTime()}] [${second.jobName}] [SUCCESS] 调试模拟节点完成。`]);
          }
          if (third) {
            setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] 检测到下游依赖，正在拉起节点: ${third.jobName} ...`]);
            setDesignerNodes((prev) => prev.map((node) => (node.id === third.id ? { ...node, status: 'RUNNING', duration: '正在执行...' } : node)));
          }
        },
      },
      {
        delay: 10500,
        action: () => {
          const third = designerNodes[2];
          if (third) {
            setDebugLogs((prev) => [...prev, `[${formatTime()}] [${third.jobName}] [INFO] 调试模拟执行中。`]);
          }
        },
      },
      {
        delay: 12000,
        action: () => {
          const third = designerNodes[2];
          if (third) {
            setDesignerNodes((prev) => prev.map((node) => (node.id === third.id ? { ...node, status: 'SUCCESS', duration: '1.2s' } : node)));
            setDebugLogs((prev) => [...prev, `[${formatTime()}] [${third.jobName}] [SUCCESS] 调试模拟节点完成。`]);
          }
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] [SUCCESS] 恭喜！工作流中的所有 DAG 任务节点均运行成功，调度流程流转完成，状态: SUCCESS`]);

          if (selectedWorkflow.alertChannelId) {
            const channel = channelsList.find((item) => item.id === selectedWorkflow.alertChannelId);
            if (channel) {
              setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] [ALARM] [SUCCESS] 已通过系统告警网关向通道 "${channel.name}" 成功发送通知 (类型: ${channel.type?.toUpperCase() ?? 'UNKNOWN'})，推送消息包状态: SENT (200 OK)`]);
            }
          }

          setIsDebugging(false);
          showToast('工作流调试运行完成');
        },
      },
    ];

    logsTimeline.forEach((item) => {
      setTimeout(item.action, item.delay);
    });
  };

  const openWorkflowLogs = (workflow: Workflow) => {
    if (debugLogs.length === 0) {
      setDebugLogs([
        `[${formatTime()}] [SYSTEM] 已载入工作流「${workflow.name}」最近一次运行日志。`,
        `[${formatTime()}] [SCHEDULER] 调度周期：${workflow.period}，Cron：${workflow.cron}`,
        `[${formatTime()}] [SCHEDULER] 最近执行时间：${workflow.lastRunTime || '暂无记录'}，下次计划时间：${workflow.nextRunTime || '-'}`,
      ]);
    }
    setDebugConsoleOpen(true);
  };

  const openWorkflowDesigner = () => {
    setDesignerNodes([]);
    setDesignerEdges([]);
  };

  const handleRollbackSnapshot = (snapshot: VersionSnapshot) => {
    setDesignerNodes(snapshot.nodes.map((node) => ({ ...node, status: 'IDLE', duration: '-' })));
    setDesignerEdges(snapshot.edges);
    showToast(`成功回滚到历史版本: ${snapshot.version}`);
  };

  return {
    connectingFromId,
    debugConsoleOpen,
    debugLogs,
    designerEdges,
    designerNodes,
    handleAnchorClick,
    handleCanvasDrop,
    handleDragStartFromPool,
    handleNodeMouseDown,
    handleRollbackSnapshot,
    handleSaveNodeConfig,
    handleStartDebug,
    isDebugging,
    nodeConfigModalOpen,
    nodeToConfig,
    openWorkflowDesigner,
    openWorkflowLogs,
    setConnectingFromId,
    setDebugConsoleOpen,
    setDebugLogs,
    setDesignerEdges,
    setDesignerNodes,
    setIsDebugging,
    setNodeConfigModalOpen,
    setNodeToConfig,
    toggleEdgeStrategy,
  };
}
