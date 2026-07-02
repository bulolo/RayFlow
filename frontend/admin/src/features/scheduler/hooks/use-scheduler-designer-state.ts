'use client';

import { useState, type RefObject } from 'react';
import { atomicJobs, initialDesignerEdges, initialDesignerNodes } from '@/features/scheduler/mock-data';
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
  const [designerEdges, setDesignerEdges] = useState<WorkflowEdge[]>(initialDesignerEdges);
  const [designerNodes, setDesignerNodes] = useState<WorkflowNode[]>(initialDesignerNodes);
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

  const handleDragStartFromPool = (event: React.DragEvent, job: (typeof atomicJobs)[number]) => {
    event.dataTransfer.setData('application/json', JSON.stringify(job));
  };

  const handleCanvasDrop = (event: React.DragEvent) => {
    event.preventDefault();
    if (!canvasRef.current) return;

    try {
      const jobDataStr = event.dataTransfer.getData('application/json');
      if (!jobDataStr) return;
      const job = JSON.parse(jobDataStr) as (typeof atomicJobs)[number];
      const rect = canvasRef.current.getBoundingClientRect();
      const x = Math.max(10, event.clientX - rect.left - 100);
      const y = Math.max(10, event.clientY - rect.top - 60);

      const newNode: WorkflowNode = {
        id: String(Date.now()),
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
          const node1 = designerNodes.find((node) => node.id === '1');
          const maxRet = node1?.maxRetries ?? 3;
          setDesignerNodes((prev) => prev.map((node) => (node.id === '1' ? { ...node, status: 'RUNNING', duration: '正在执行...' } : node)));
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [ods-user-log-sync] [INFO] 正在初始化 Flink SQL Client 并解析 SQL 文件...`]);
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [ods-user-log-sync] [INFO] 已自动插值替换 Flink SQL 中绑定的变量 \${dt} => '2026-06-29'`]);
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [ods-user-log-sync] [INFO] 提交批处理任务至 Flink Cluster. Client JobID: f8a3d90e2b. 重试策略: 最大重试 ${maxRet} 次, 间隔 ${node1?.retryInterval ?? 30}s`]);
        },
      },
      {
        delay: 4500,
        action: () => {
          setDesignerNodes((prev) => prev.map((node) => (node.id === '1' ? { ...node, status: 'SUCCESS', duration: '1.8s' } : node)));
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [ods-user-log-sync] [SUCCESS] Flink SQL 批运行完毕，数据写出到 ODS 黑洞接收器! 任务结束，耗时 1.8s.`]);
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] 检测到上游连接线依赖条件: WAIT_SUCCESS (成功触发). 正在拉起节点 2: dwd-click-event-cleanup ...`]);
          setDesignerNodes((prev) => prev.map((node) => (node.id === '2' ? { ...node, status: 'RUNNING', duration: '正在执行...' } : node)));
        },
      },
      {
        delay: 6500,
        action: () => {
          const node2 = designerNodes.find((node) => node.id === '2');
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [dwd-click-event-cleanup] [INFO] 正在解析 Main Class 入口类: com.example.RayFlowJobMain`]);
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [dwd-click-event-cleanup] [INFO] 正在读取后端 JAR 包本地缓存. 大小: 14.2 MB`]);
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [dwd-click-event-cleanup] [INFO] 提交流式拓扑图成功. Flink Cluster JobID: jar-942ba31f. 限时: ${node2?.timeoutMinutes ?? 30} 分钟`]);
        },
      },
      {
        delay: 8500,
        action: () => {
          setDesignerNodes((prev) => prev.map((node) => (node.id === '2' ? { ...node, status: 'SUCCESS', duration: '2.1s' } : node)));
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [dwd-click-event-cleanup] [SUCCESS] JAR 任务执行通过！状态：已完成，耗时 2.1s。`]);
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [SYSTEM] 检测到下游连接线依赖条件: WAIT_SUCCESS (成功触发). 正在拉起节点 3: flink-sql-select-preview-demo ...`]);
          setDesignerNodes((prev) => prev.map((node) => (node.id === '3' ? { ...node, status: 'RUNNING', duration: '正在执行...' } : node)));
        },
      },
      {
        delay: 10500,
        action: () => {
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [flink-sql-select-preview-demo] [INFO] 正在建立 Flink 调试结果临时数据接收管道...`]);
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [flink-sql-select-preview-demo] [INFO] SQL 任务提交成功，状态：运行中`]);
        },
      },
      {
        delay: 12000,
        action: () => {
          setDesignerNodes((prev) => prev.map((node) => (node.id === '3' ? { ...node, status: 'SUCCESS', duration: '1.2s' } : node)));
          setDebugLogs((prev) => [...prev, `[${formatTime()}] [flink-sql-select-preview-demo] [SUCCESS] 实时指标接收管道就绪！任务结束，耗时 1.2s.`]);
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

  const openWorkflowDesigner = (workflow: Workflow) => {
    if (workflow.id === 1) {
      setDesignerNodes([
        { id: '1', jobName: 'ods-user-log-sync', type: 'SQL', status: 'SUCCESS', duration: '2m 14s', x: 30, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' },
        { id: '2', jobName: 'dwd-click-event-cleanup', type: 'JAR', status: 'RUNNING', duration: '处理中...', x: 300, y: 70, maxRetries: 0, retryInterval: 60, timeoutMinutes: 30, onTimeout: 'KILL_AND_ALARM' },
        { id: '3', jobName: 'flink-sql-select-preview-demo', type: 'SQL', status: 'PENDING', duration: '挂起中', x: 570, y: 150, maxRetries: 2, retryInterval: 120, timeoutMinutes: 0, onTimeout: 'ALARM_ONLY' },
      ]);
      setDesignerEdges([
        { from: '1', to: '2', strategy: 'WAIT_SUCCESS' },
        { from: '2', to: '3', strategy: 'WAIT_SUCCESS' },
      ]);
      return;
    }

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
