'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { AlertCircle, Calendar, CheckCircle2, Clock, GitBranch, History, Link2, Play, Plus, RefreshCw, Save, Settings, Sliders, Terminal, Trash2, X } from 'lucide-react';
import { Badge, Button, Select, Modal, Field, Textarea } from '@/components/ui';
import { TableEmpty, TablePagination, TableShell, TableToolbar } from '@/components/data-display/table-shell';
import { useNotificationChannels } from '@/lib/notification-channels';
import {
  atomicJobs,
  initialDesignerEdges,
  initialDesignerNodes,
  initialSelectedWorkflow,
  initialWorkflowVersions,
  initialWorkflows,
} from '@/features/scheduler/mock-data';
import {
  HistoryVersionsModal,
  SaveVersionModal,
  ScheduleConfigModal,
} from '@/features/scheduler/components/scheduler-modals';
import type { VersionSnapshot, Workflow, WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';
import { edgeStrategyLabel, nextEdgeStrategy, wouldCauseCycle } from '@/features/scheduler/utils';

function schedulerStatusLabel(status?: string) {
  const labels: Record<string, string> = {
    FAILED: '失败',
    FINISHED: '已完成',
    IDLE: '空闲',
    PENDING: '等待中',
    RUNNING: '运行中',
    SUCCESS: '成功',
  };
  return status ? labels[status] ?? status : '-';
}

export function SchedulerWorkspace() {
  const channelsQuery = useNotificationChannels();
  const channelsList = channelsQuery.data?.list ?? [];

  const [viewMode, setViewMode] = useState<'workflows' | 'designer'>('workflows');
  const [selectedWorkflow, setSelectedWorkflow] = useState<Workflow | null>(initialSelectedWorkflow);
  const [workflowsList, setWorkflowsList] = useState<Workflow[]>(initialWorkflows);
  const [workflowKeyword, setWorkflowKeyword] = useState('');
  const [workflowPage, setWorkflowPage] = useState(1);
  const [workflowPageSize, setWorkflowPageSize] = useState(10);
  const [designerNodes, setDesignerNodes] = useState<WorkflowNode[]>(initialDesignerNodes);
  const [designerEdges, setDesignerEdges] = useState<WorkflowEdge[]>(initialDesignerEdges);

  const [connectingFromId, setConnectingFromId] = useState<string | null>(null);

  // 1. 自定义删除确认弹窗
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [workflowToDelete, setWorkflowToDelete] = useState<Workflow | null>(null);

  // 2. 定时任务配置 Modal 弹窗
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [workflowToConfig, setWorkflowToConfig] = useState<Workflow | null>(null);

  // 3. 调试控制台及运行状态模拟
  const [isDebugging, setIsDebugging] = useState(false);
  const [debugConsoleOpen, setDebugConsoleOpen] = useState(false);
  const [debugLogs, setDebugLogs] = useState<string[]>([]);
  const consoleBottomRef = useRef<HTMLDivElement>(null);
  const formatTime = () => new Date().toTimeString().split(' ')[0];

  const filteredWorkflows = useMemo(() => {
    const keyword = workflowKeyword.trim().toLowerCase();
    if (!keyword) return workflowsList;
    return workflowsList.filter((workflow) =>
      [
        workflow.name,
        workflow.description,
        workflow.period,
        workflow.cron,
        workflow.status,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(keyword),
    );
  }, [workflowKeyword, workflowsList]);
  const workflowTotal = filteredWorkflows.length;
  const workflowPageCount = Math.max(1, Math.ceil(workflowTotal / workflowPageSize));
  const workflowRows = filteredWorkflows.slice((workflowPage - 1) * workflowPageSize, workflowPage * workflowPageSize);

  // 建议 B: 版本快照管理状态
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [saveRemarkModalOpen, setSaveRemarkModalOpen] = useState(false);
  const [versionRemark, setVersionRemark] = useState('');

  // 每个工作流的历史快照记录 Mock
  const [workflowVersions, setWorkflowVersions] = useState<Record<number, VersionSnapshot[]>>(initialWorkflowVersions);

  // 建议 C: 单任务节点策略配置弹窗状态
  const [nodeConfigModalOpen, setNodeConfigModalOpen] = useState(false);
  const [nodeToConfig, setNodeToConfig] = useState<WorkflowNode | null>(null);

  // 4. 新建工作流 Modal 弹窗
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [newWorkflowName, setNewWorkflowName] = useState('');
  const [newWorkflowDesc, setNewWorkflowDesc] = useState('');

  // 自定义 Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (message: string) => {
    setToastMessage(message);
    setTimeout(() => setToastMessage(null), 2500);
  };

  const canvasRef = useRef<HTMLDivElement>(null);

  // 终端日志自动滚到底部
  useEffect(() => {
    if (consoleBottomRef.current) {
      consoleBottomRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [debugLogs]);

  const handleNodeMouseDown = (e: React.MouseEvent, nodeId: string) => {
    e.preventDefault();
    const node = designerNodes.find(n => n.id === nodeId);
    if (!node) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const initialX = node.x;
    const initialY = node.y;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      setDesignerNodes(prev =>
        prev.map(n => (n.id === nodeId ? { ...n, x: Math.max(10, initialX + dx), y: Math.max(10, initialY + dy) } : n))
      );
    };

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleDragStartFromPool = (e: React.DragEvent, job: typeof atomicJobs[0]) => {
    e.dataTransfer.setData('application/json', JSON.stringify(job));
  };

  const handleCanvasDrop = (e: React.DragEvent) => {
    e.preventDefault();
    if (!canvasRef.current) return;

    try {
      const jobDataStr = e.dataTransfer.getData('application/json');
      if (!jobDataStr) return;
      const job = JSON.parse(jobDataStr) as typeof atomicJobs[0];

      const rect = canvasRef.current.getBoundingClientRect();
      const x = Math.max(10, e.clientX - rect.left - 100);
      const y = Math.max(10, e.clientY - rect.top - 60);

      const newId = String(Date.now());
      const newNode: WorkflowNode = {
        id: newId,
        jobName: job.name,
        type: job.type as 'SQL' | 'JAR',
        status: 'IDLE',
        duration: '-',
        x,
        y,
        maxRetries: 3,
        retryInterval: 60,
        timeoutMinutes: 0,
        onTimeout: 'ALARM_ONLY'
      };

      setDesignerNodes(prev => [...prev, newNode]);
    } catch (err) {
      console.error('Drop error:', err);
    }
  };

  const handleAnchorClick = (e: React.MouseEvent, nodeId: string) => {
    e.stopPropagation();
    if (connectingFromId === null) {
      setConnectingFromId(nodeId);
    } else {
      if (connectingFromId !== nodeId) {
        const edgeExists = designerEdges.some(edge => edge.from === connectingFromId && edge.to === nodeId);
        if (!edgeExists) {
          // 进行拓扑循环依赖成环校验
          if (wouldCauseCycle(connectingFromId, nodeId, designerEdges)) {
            showToast('🚨 建立依赖失败：检测到循环依赖环路！');
          } else {
            setDesignerEdges(prev => [...prev, { from: connectingFromId, to: nodeId, strategy: 'WAIT_SUCCESS' }]);
            showToast('已成功建立节点依赖！');
          }
        }
      }
      setConnectingFromId(null);
    }
  };

  const handleOpenCreateModal = () => {
    setNewWorkflowName('');
    setNewWorkflowDesc('');
    setCreateModalOpen(true);
  };

  const handleConfirmCreateWorkflow = () => {
    if (!newWorkflowName.trim()) {
      showToast('⚠️ 请填写工作流名称！');
      return;
    }
    const nextId = workflowsList.length + 1;
    const newWorkflow: Workflow = {
      id: nextId,
      name: newWorkflowName.trim(),
      description: newWorkflowDesc.trim() || '新创建的数据工作流，包含多任务调度编排依赖。',
      cron: '0 0 12 * * ?',
      period: '每天 12:00',
      status: 'PAUSED',
      nodeCount: 0,
      lastRunTime: '-',
      nextRunTime: '等待配置',
      successRate: '100%',
      executionMode: 'TOPOLOGY',
      failureStrategy: 'BLOCK_ALL',
      concurrentPolicy: 'SERIAL_RUNS',
      variables: [],
    };
    setWorkflowsList([...workflowsList, newWorkflow]);
    setCreateModalOpen(false);
    showToast('新建工作流成功！');
  };

  // 建议 B: 拦截保存，唤起版本备注对话框
  const handleSaveClick = () => {
    setVersionRemark('');
    setSaveRemarkModalOpen(true);
  };

  const handleConfirmSaveVersion = () => {
    if (!selectedWorkflow) return;
    const wfId = selectedWorkflow.id;
    const versionCount = (workflowVersions[wfId]?.length ?? 0) + 1;
    const newVersionName = `V${versionCount}`;

    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
    const newSnapshot: VersionSnapshot = {
      version: newVersionName,
      time: nowStr,
      nodes: [...designerNodes],
      edges: [...designerEdges],
      remark: versionRemark.trim() || `版本快照更新（共 ${designerNodes.length} 个任务节点）`
    };

    setWorkflowVersions(prev => ({
      ...prev,
      [wfId]: [...(prev[wfId] ?? []), newSnapshot]
    }));

    const updatedWorkflow = { ...selectedWorkflow, nodeCount: designerNodes.length };
    setWorkflowsList(prev =>
      prev.map(w => (w.id === wfId ? updatedWorkflow : w))
    );
    setSelectedWorkflow(updatedWorkflow);

    setSaveRemarkModalOpen(false);
    showToast(`版本快照 ${newVersionName} 保存成功！`);
  };

  // 建议 B: 回滚到指定历史快照
  const handleRollbackSnapshot = (snapshot: VersionSnapshot) => {
    setDesignerNodes(snapshot.nodes.map(n => ({ ...n, status: 'IDLE', duration: '-' })));
    setDesignerEdges(snapshot.edges);
    setHistoryModalOpen(false);
    showToast(`成功回滚到历史版本: ${snapshot.version}`);
  };

  // 保存全局调度与变量策略
  const handleSaveScheduleConfig = () => {
    if (!workflowToConfig) return;
    setWorkflowsList(prev =>
      prev.map(w => (w.id === workflowToConfig.id ? workflowToConfig : w))
    );
    if (selectedWorkflow && selectedWorkflow.id === workflowToConfig.id) {
      setSelectedWorkflow(workflowToConfig);
    }
    setScheduleModalOpen(false);
    showToast('调度定时与变量参数配置保存成功！');
  };

  // 建议 C: 确认保存单个节点的微观重试与超时配置
  const handleSaveNodeConfig = () => {
    if (!nodeToConfig) return;
    setDesignerNodes(prev =>
      prev.map(n => (n.id === nodeToConfig.id ? { ...nodeToConfig } : n))
    );
    setNodeConfigModalOpen(false);
    showToast(`已成功应用节点「${nodeToConfig.jobName}」的重试容错策略！`);
  };

  // 轮流切换连线的前置判定条件
  const toggleEdgeStrategy = (e: React.MouseEvent, edge: WorkflowEdge) => {
    e.stopPropagation();
    const nextStrategy = nextEdgeStrategy(edge.strategy);

    setDesignerEdges(prev =>
      prev.map(item =>
        item.from === edge.from && item.to === edge.to
          ? { ...item, strategy: nextStrategy }
          : item
      )
    );
    showToast(`依赖条件已切换为: ${edgeStrategyLabel(nextStrategy)}`);
  };

  // 启动高保真工作流调试运行模拟系统 (融合了变量翻译 & 节点级重试日志)
  const handleStartDebug = () => {
    if (!selectedWorkflow || designerNodes.length === 0) return;

    setIsDebugging(true);
    setDebugConsoleOpen(true);
    setDebugLogs([]);

    // 初始化所有节点为 PENDING 等待状态
    setDesignerNodes(prev => prev.map(n => ({ ...n, status: 'PENDING', duration: '等待中' })));

    // 建议 D: 动态翻译全局参数
    const activeVariables = selectedWorkflow.variables ?? [];

    const logsTimeline = [
      {
        delay: 500,
        action: () => {
          setDebugLogs(prev => [...prev, `[${formatTime()}] [SYSTEM] 开始对工作流 "${selectedWorkflow.name}" 进行全拓扑调度运行模拟...`]);
          setDebugLogs(prev => [...prev, `[${formatTime()}] [SYSTEM] 全局策略 - 拓扑模式: ${selectedWorkflow.executionMode === 'TOPOLOGY' ? '拓扑分流并行' : '单队列强串行'} | 失败控制: ${selectedWorkflow.failureStrategy === 'BLOCK_ALL' ? '失败强阻断 (BLOCK)' : '忽略失败继续 (CONTINUE)'}`]);

          // 渲染全局参数的翻译解析
          if (activeVariables.length > 0) {
            setDebugLogs(prev => [...prev, `[${formatTime()}] [SYSTEM] [VARIABLES] 正在对工作流运行时参数进行上下文插值编译：`]);
            activeVariables.forEach(v => {
              let translatedVal = v.value;
              if (v.key === 'dt') translatedVal = '2026-06-29'; // 模拟 T-1 翻译结果
              if (v.key === 'audit_month') translatedVal = '2026-05'; // 模拟 T-1 月翻译结果
              setDebugLogs(prev => [...prev, `    ├─ 变量插值: \${${v.key}} => "${translatedVal}" (表达式: ${v.value})`]);
            });
          }

          // 仿真告警渠道绑定检测日志
          if (selectedWorkflow.alertChannelId) {
            const ch = channelsList.find(c => c.id === selectedWorkflow.alertChannelId);
            if (ch) {
              setDebugLogs(prev => [...prev, `[${formatTime()}] [SYSTEM] [ALARM] 告警网关就绪 - 已成功读取系统设置并绑定通道: "${ch.name}" [协议: ${ch.type.toUpperCase()}]`]);
            } else {
              setDebugLogs(prev => [...prev, `[${formatTime()}] [SYSTEM] [ALARM] 告警网关就绪 - 绑定通道 ID: ${selectedWorkflow.alertChannelId} (通道未启用)`]);
            }
          } else {
            setDebugLogs(prev => [...prev, `[${formatTime()}] [SYSTEM] [ALARM] [WARNING] 当前工作流未绑定任何系统告警渠道，运行异常时将仅在平台本地记录！`]);
          }
        }
      },
      {
        delay: 2200,
        action: () => {
          const node1 = designerNodes.find(n => n.id === '1');
          const maxRet = node1?.maxRetries ?? 3;
          // 运行节点 1
          setDesignerNodes(prev => prev.map(n => n.id === '1' ? { ...n, status: 'RUNNING', duration: '正在执行...' } : n));
          setDebugLogs(prev => [...prev, `[${formatTime()}] [ods-user-log-sync] [INFO] 正在初始化 Flink SQL Client 并解析 SQL 文件...`]);
          setDebugLogs(prev => [...prev, `[${formatTime()}] [ods-user-log-sync] [INFO] 已自动插值替换 Flink SQL 中绑定的变量 \${dt} => '2026-06-29'`]);
          setDebugLogs(prev => [...prev, `[${formatTime()}] [ods-user-log-sync] [INFO] 提交批处理任务至 Flink Cluster. Client JobID: f8a3d90e2b. 重试策略: 最大重试 ${maxRet} 次, 间隔 ${node1?.retryInterval ?? 30}s`]);
        }
      },
      {
        delay: 4500,
        action: () => {
          // 节点 1 SUCCESS
          setDesignerNodes(prev => prev.map(n => n.id === '1' ? { ...n, status: 'SUCCESS', duration: '1.8s' } : n));
          setDebugLogs(prev => [...prev, `[${formatTime()}] [ods-user-log-sync] [SUCCESS] Flink SQL 批运行完毕，数据写出到 ODS 黑洞接收器! 任务结束，耗时 1.8s.`]);
          setDebugLogs(prev => [...prev, `[${formatTime()}] [SYSTEM] 检测到上游连接线依赖条件: WAIT_SUCCESS (成功触发). 正在拉起节点 2: dwd-click-event-cleanup ...`]);

          // 运行节点 2
          setDesignerNodes(prev => prev.map(n => n.id === '2' ? { ...n, status: 'RUNNING', duration: '正在执行...' } : n));
        }
      },
      {
        delay: 6500,
        action: () => {
          const node2 = designerNodes.find(n => n.id === '2');
          setDebugLogs(prev => [...prev, `[${formatTime()}] [dwd-click-event-cleanup] [INFO] 正在解析 Main Class 入口类: com.example.RayFlowJobMain`]);
          setDebugLogs(prev => [...prev, `[${formatTime()}] [dwd-click-event-cleanup] [INFO] 正在读取后端 JAR 包本地缓存. 大小: 14.2 MB`]);
          setDebugLogs(prev => [...prev, `[${formatTime()}] [dwd-click-event-cleanup] [INFO] 提交流式拓扑图成功. Flink Cluster JobID: jar-942ba31f. 限时: ${node2?.timeoutMinutes ?? 30} 分钟`]);
        }
      },
      {
        delay: 8500,
        action: () => {
          // 节点 2 SUCCESS
          setDesignerNodes(prev => prev.map(n => n.id === '2' ? { ...n, status: 'SUCCESS', duration: '2.1s' } : n));
          setDebugLogs(prev => [...prev, `[${formatTime()}] [dwd-click-event-cleanup] [SUCCESS] JAR 任务执行通过！状态：已完成，耗时 2.1s。`]);
          setDebugLogs(prev => [...prev, `[${formatTime()}] [SYSTEM] 检测到下游连接线依赖条件: WAIT_SUCCESS (成功触发). 正在拉起节点 3: flink-sql-select-preview-demo ...`]);

          // 运行节点 3
          setDesignerNodes(prev => prev.map(n => n.id === '3' ? { ...n, status: 'RUNNING', duration: '正在执行...' } : n));
        }
      },
      {
        delay: 10500,
        action: () => {
          setDebugLogs(prev => [...prev, `[${formatTime()}] [flink-sql-select-preview-demo] [INFO] 正在建立 Flink 调试结果临时数据接收管道...`]);
          setDebugLogs(prev => [...prev, `[${formatTime()}] [flink-sql-select-preview-demo] [INFO] SQL 任务提交成功，状态：运行中`]);
        }
      },
      {
        delay: 12000,
        action: () => {
          // 节点 3 SUCCESS，工作流结束
          setDesignerNodes(prev => prev.map(n => n.id === '3' ? { ...n, status: 'SUCCESS', duration: '1.2s' } : n));
          setDebugLogs(prev => [...prev, `[${formatTime()}] [flink-sql-select-preview-demo] [SUCCESS] 实时指标接收管道就绪！任务结束，耗时 1.2s.`]);
          setDebugLogs(prev => [...prev, `[${formatTime()}] [SYSTEM] [SUCCESS] 恭喜！工作流中的所有 DAG 任务节点均运行成功，调度流程流转完成，状态: SUCCESS`]);

          // 模拟通过已绑定的系统告警渠道推送结果
          if (selectedWorkflow.alertChannelId) {
            const ch = channelsList.find(c => c.id === selectedWorkflow.alertChannelId);
            if (ch) {
              setDebugLogs(prev => [...prev, `[${formatTime()}] [SYSTEM] [ALARM] [SUCCESS] 已通过系统告警网关向通道 "${ch.name}" 成功发送通知 (类型: ${ch.type.toUpperCase()})，推送消息包状态: SENT (200 OK)`]);
            }
          }

          setIsDebugging(false);
          showToast('工作流调试模拟运行成功！');
        }
      }
    ];

    // 依设定延时依次执行 timeline 中的动作
    logsTimeline.forEach(item => {
      setTimeout(item.action, item.delay);
    });
  };

  const openWorkflowLogs = (workflow: Workflow) => {
    setSelectedWorkflow(workflow);
    if (debugLogs.length === 0) {
      setDebugLogs([
        `[${formatTime()}] [SYSTEM] 已载入工作流「${workflow.name}」最近一次运行日志。`,
        `[${formatTime()}] [SCHEDULER] 调度周期：${workflow.period}，Cron：${workflow.cron}`,
        `[${formatTime()}] [SCHEDULER] 最近执行时间：${workflow.lastRunTime || '暂无记录'}，下次计划时间：${workflow.nextRunTime || '-'}`,
      ]);
    }
    setDebugConsoleOpen(true);
    setViewMode('designer');
  };

  return (
    <main className="min-h-0 overflow-y-auto px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      {/* 头部 */}
      <div className="mb-6 flex flex-col gap-4 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-primary shadow-sm">
              <Calendar className="h-4 w-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">任务调度</h1>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">
            管理工作流编排、依赖关系、调度策略和调试运行。
          </p>
        </div>

        {viewMode === 'designer' && selectedWorkflow && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-white px-3 py-2 shadow-sm">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-400">当前编排</div>
              <div className="truncate text-sm font-bold text-slate-900">{selectedWorkflow.name}</div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
            <Button
              onClick={() => {
                setViewMode('workflows');
                setConnectingFromId(null);
                setIsDebugging(false);
                setDebugConsoleOpen(false);
              }}
              variant="secondary"
              size="sm"
              disabled={isDebugging}
            >
              返回列表
            </Button>
            {/* 建议 B: 历史版本快照 */}
            <Button
              onClick={() => setHistoryModalOpen(true)}
              variant="secondary"
              size="sm"
              className="active:scale-95 transition-all"
              disabled={isDebugging}
            >
              <History className="h-3.5 w-3.5" />
              历史版本
            </Button>
            <Button
              onClick={() => {
                setWorkflowToConfig({ ...selectedWorkflow });
                setScheduleModalOpen(true);
              }}
              variant="secondary"
              size="sm"
              className="active:scale-95 transition-all"
              disabled={isDebugging}
            >
              <Clock className="h-3.5 w-3.5" />
              控制与变量设置
            </Button>
            <Button
              onClick={handleStartDebug}
              disabled={isDebugging || designerNodes.length === 0}
              size="sm"
              className="bg-amber-600 border-amber-700 text-white hover:bg-amber-500 active:scale-95 transition-all disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isDebugging ? 'animate-spin' : ''}`} />
              调试运行
            </Button>
            <Button
              onClick={() => setDebugConsoleOpen((open) => !open)}
              variant="secondary"
              size="sm"
              className="active:scale-95 transition-all"
            >
              <Terminal className="h-3.5 w-3.5" />
              运行日志
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="active:scale-95 transition-all"
              onClick={handleSaveClick}
              disabled={isDebugging}
            >
              <Save className="h-3.5 w-3.5" />
              保存 DAG 编排
            </Button>
            </div>
          </div>
        )}
      </div>

      {/* 工作流列表 */}
      {viewMode === 'workflows' && (
        <div className="space-y-6">
          <TableToolbar
            action={(
              <Button onClick={handleOpenCreateModal} variant="primary" size="sm">
                <Plus className="h-3.5 w-3.5" />
                新建工作流
              </Button>
            )}
            count={workflowTotal}
            onSearchChange={(value) => {
              setWorkflowKeyword(value);
              setWorkflowPage(1);
            }}
            searchPlaceholder="搜索工作流名称、描述、周期或状态"
            searchValue={workflowKeyword}
          />

          <TableShell>
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-border-subtle bg-slate-50/70 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">工作流</th>
                  <th className="px-5 py-3 font-semibold">状态</th>
                  <th className="px-5 py-3 font-semibold">节点</th>
                  <th className="px-5 py-3 font-semibold">失败策略</th>
                  <th className="px-5 py-3 font-semibold">告警渠道</th>
                  <th className="px-5 py-3 font-semibold">最近执行</th>
                  <th className="px-5 py-3 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle bg-white">
                {workflowRows.length ? (
                  workflowRows.map((wf) => (
                    <tr key={wf.id} className="transition-colors hover:bg-slate-50/50">
                      <td className="max-w-[300px] px-5 py-3">
                        <div className="flex min-w-0 items-start gap-2">
                          <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                          <div className="min-w-0">
                            <div className="truncate font-bold text-slate-900" title={wf.name}>{wf.name}</div>
                            <div className="mt-0.5 line-clamp-1 text-xs font-medium text-slate-400" title={wf.description}>{wf.description}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <button
                          onClick={() => {
                            const nextStatus = wf.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
                            setWorkflowsList(prev => prev.map(w => w.id === wf.id ? { ...w, status: nextStatus } : w));
                            showToast(`工作流已${nextStatus === 'ACTIVE' ? '开启自动调度' : '暂停调度托管'}`);
                          }}
                          className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs font-semibold transition-colors ${wf.status === 'ACTIVE'
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100/60'
                            : 'border-border bg-zinc-50 text-muted-foreground hover:bg-zinc-100/60'
                          }`}
                          title="点击切换启用/暂停"
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${wf.status === 'ACTIVE' ? 'bg-emerald-500' : 'bg-muted-foreground/50'}`} />
                          {wf.status === 'ACTIVE' ? '已启用' : '已暂停'}
                        </button>
                      </td>
                      <td className="px-5 py-3 text-xs font-semibold text-slate-500">{wf.nodeCount} 个</td>
                      <td className="px-5 py-3 text-xs font-semibold text-slate-500">
                        {wf.failureStrategy === 'BLOCK_ALL' ? '阻断' : '继续'}
                      </td>
                      <td className="max-w-[180px] truncate px-5 py-3 text-xs font-semibold text-slate-500">
                        {wf.alertChannelId ? channelsList.find(c => c.id === wf.alertChannelId)?.name ?? `通道 ${wf.alertChannelId}` : '未绑定'}
                      </td>
                      <td className="px-5 py-3 text-xs font-semibold text-slate-500">{wf.lastRunTime}</td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            onClick={() => {
                              setWorkflowToConfig({ ...wf });
                              setScheduleModalOpen(true);
                            }}
                            variant="ghost"
                            className="h-7 w-7 p-0"
                            title="控制设置"
                            aria-label="控制设置"
                          >
                            <Clock className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            onClick={() => {
                              setSelectedWorkflow(wf);
                              if (wf.id === 1) {
                                setDesignerNodes([
                                  { id: '1', jobName: 'ods-user-log-sync', type: 'SQL', status: 'SUCCESS', duration: '2m 14s', x: 30, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' },
                                  { id: '2', jobName: 'dwd-click-event-cleanup', type: 'JAR', status: 'RUNNING', duration: '处理中...', x: 300, y: 70, maxRetries: 0, retryInterval: 60, timeoutMinutes: 30, onTimeout: 'KILL_AND_ALARM' },
                                  { id: '3', jobName: 'flink-sql-select-preview-demo', type: 'SQL', status: 'PENDING', duration: '挂起中', x: 570, y: 150, maxRetries: 2, retryInterval: 120, timeoutMinutes: 0, onTimeout: 'ALARM_ONLY' },
                                ]);
                                setDesignerEdges([
                                  { from: '1', to: '2', strategy: 'WAIT_SUCCESS' },
                                  { from: '2', to: '3', strategy: 'WAIT_SUCCESS' },
                                ]);
                              } else {
                                setDesignerNodes([]);
                                setDesignerEdges([]);
                              }
                              setViewMode('designer');
                            }}
                            variant="ghost"
                            className="h-7 w-7 p-0"
                            title="编排依赖"
                            aria-label="编排依赖"
                          >
                            <Settings className="h-3.5 w-3.5" />
                          </Button>
                          <Button variant="ghost" className="h-7 w-7 p-0" disabled={wf.nodeCount === 0} title="运行" aria-label="运行">
                            <Play className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            onClick={() => {
                              openWorkflowLogs(wf);
                            }}
                            variant="ghost"
                            className="h-7 w-7 p-0"
                            title="运行日志"
                            aria-label="运行日志"
                          >
                            <Terminal className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            onClick={() => {
                              setWorkflowToDelete(wf);
                              setDeleteConfirmOpen(true);
                            }}
                            variant="ghost"
                            className="h-7 w-7 p-0 text-rose-600 hover:text-rose-700"
                            title="删除"
                            aria-label="删除"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <TableEmpty colSpan={7} message="暂无工作流" />
                )}
              </tbody>
            </table>
            <TablePagination
              end={Math.min(workflowPage * workflowPageSize, workflowTotal)}
              onPageChange={setWorkflowPage}
              onPageSizeChange={(size) => {
                setWorkflowPage(1);
                setWorkflowPageSize(size);
              }}
              page={workflowPage}
              pageCount={workflowPageCount}
              pageSize={workflowPageSize}
              start={(workflowPage - 1) * workflowPageSize + 1}
              total={workflowTotal}
            />
          </TableShell>
        </div>
      )}

      {/* 编排设计器 */}
      {viewMode === 'designer' && selectedWorkflow && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 min-h-[480px]">
            {/* 1. 左侧：原子作业源 */}
            <div className="lg:col-span-1 rounded-xl border border-border-subtle bg-white p-6 shadow-card flex flex-col h-[480px]">
              <div className="border-b border-border-subtle pb-3 mb-2">
                <span className="text-sm font-bold text-foreground tracking-tight block pt-0.5">原子作业源</span>
                <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
                  按住作业并拖到右侧画布，松开即可添加节点。
                </p>
              </div>

              <div className="flex-1 overflow-y-auto mt-3 space-y-2.5 pr-1 select-none">
                {atomicJobs.map((job) => (
                  <div
                    key={job.name}
                    draggable={!isDebugging}
                    onDragStart={(e) => handleDragStartFromPool(e, job)}
                    className={`rounded-lg border border-border bg-zinc-50/50 p-3 transition-all group flex flex-col gap-1 min-w-0 w-full ${isDebugging
                        ? 'opacity-50 cursor-not-allowed'
                        : 'hover:border-primary/20 hover:bg-white hover:-translate-y-0.5 shadow-sm hover:shadow-md cursor-grab active:cursor-grabbing'
                      }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 w-full">
                      <span className={`px-1.5 py-0.5 rounded text-xs font-bold shrink-0 w-10 text-center leading-none ${job.type === 'SQL' ? 'bg-blue-50 text-blue-600 border border-blue-100' : 'bg-amber-50 text-amber-600 border border-amber-100'
                        }`}>
                        {job.type}
                      </span>
                      <span className="text-xs font-semibold text-foreground truncate flex-1 group-hover:text-primary transition-colors" title={job.name}>
                        {job.name}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground truncate w-full pl-12 block" title={job.desc}>
                      {job.desc}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 2. 中间与右侧：画布 */}
            <div className="lg:col-span-3 rounded-xl border border-border-subtle bg-white shadow-card flex flex-col h-[480px]">
              <div className="border-b border-border-subtle bg-zinc-50/50 backdrop-blur-sm px-4 py-3 flex items-center justify-between">
                <span className="text-xs font-bold text-foreground">DAG 可视化拓扑连线画布</span>
                <span className="text-xs text-muted-foreground font-medium">双击节点可配置「单任务重试/超时策略」</span>
              </div>

              {/* 画布 */}
              <div
                ref={canvasRef}
                onDragOver={(e) => e.preventDefault()}
                onDrop={isDebugging ? undefined : handleCanvasDrop}
                className="flex-1 bg-slate-50/20 data-stream-bg relative overflow-hidden select-none"
                onClick={() => setConnectingFromId(null)}
              >
                {/* 动态 SVG 连线 */}
                <svg className="absolute inset-0 pointer-events-none w-full h-full z-0">
                  {designerEdges.map((edge, index) => {
                    const fromNode = designerNodes.find(n => n.id === edge.from);
                    const toNode = designerNodes.find(n => n.id === edge.to);
                    if (!fromNode || !toNode) return null;

                    const startX = fromNode.x + 208;
                    const startY = fromNode.y + 55;
                    const endX = toNode.x;
                    const endY = toNode.y + 55;

                    const dx = Math.abs(endX - startX) * 0.5;
                    const pathData = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;

                    const strokeColor =
                      edge.strategy === 'WAIT_SUCCESS' ? (fromNode.status === 'SUCCESS' ? '#10b981' : fromNode.status === 'FAILED' ? '#ef4444' : '#cbd5e1') :
                        edge.strategy === 'WAIT_FAILED' ? (fromNode.status === 'FAILED' ? '#ef4444' : '#cbd5e1') :
                          '#3b82f6';

                    const dashArray = fromNode.status === 'IDLE' || fromNode.status === 'PENDING' ? '4 4' : '0';

                    return (
                      <g key={`${edge.from}-${edge.to}-${index}`}>
                        <path
                          d={pathData}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth="2"
                          strokeDasharray={dashArray}
                          className="transition-all"
                        />

                        <circle cx={endX} cy={endY} r="3.5" fill={strokeColor} />

                        {/* 连线策略标签与快捷修改切换 */}
                        <foreignObject
                          x={(startX + endX) / 2 - 62}
                          y={(startY + endY) / 2 - 14}
                          width="124"
                          height="28"
                          className="overflow-visible"
                        >
                          <div className="flex items-center gap-1.5 bg-white border border-border rounded-lg px-2 py-1 shadow-sm select-none pointer-events-auto transition-colors">
                            <button
                              onClick={(e) => !isDebugging && toggleEdgeStrategy(e, edge)}
                              disabled={isDebugging}
                              className={`text-xs font-bold disabled:opacity-75 ${edge.strategy === 'WAIT_SUCCESS' ? 'text-emerald-600' :
                                  edge.strategy === 'WAIT_FAILED' ? 'text-rose-600' :
                                    'text-blue-600'
                                }`}
                              title="点击切换依赖执行策略"
                            >
                              {edge.strategy === 'WAIT_SUCCESS' ? '成功触发' :
                                edge.strategy === 'WAIT_FAILED' ? '失败触发' : '忽略失败'}
                            </button>
                            <div className="h-3 w-px bg-border" />
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setDesignerEdges(prev => prev.filter(edgeItem => !(edgeItem.from === edge.from && edgeItem.to === edge.to)));
                                showToast('已成功断开任务依赖！');
                              }}
                              disabled={isDebugging}
                              className="h-3.5 w-3.5 rounded-full hover:bg-rose-50 text-muted-foreground/60 hover:text-rose-600 flex items-center justify-center transition-colors disabled:opacity-30"
                              title="断开此依赖线"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        </foreignObject>
                      </g>
                    );
                  })}
                </svg>

                {/* DAG 节点 */}
                {designerNodes.map((node) => (
                  <div
                    key={node.id}
                    style={{ left: `${node.x}px`, top: `${node.y}px` }}
                    onDoubleClick={() => {
                      if (!isDebugging) {
                        setNodeToConfig({ ...node });
                        setNodeConfigModalOpen(true);
                      }
                    }}
                    className={`absolute w-52 flex flex-col gap-1.5 rounded-xl border bg-white p-4 shadow-sm z-10 border-border transition-all select-none group cursor-pointer ${node.status === 'SUCCESS' ? 'border-emerald-300 ring-2 ring-emerald-500/10' :
                        node.status === 'RUNNING' ? 'border-amber-300 ring-2 ring-amber-500/10 shadow-[0_4px_12px_rgba(245,158,11,0.15)] animate-pulse' :
                          node.status === 'FAILED' ? 'border-rose-300 ring-2 ring-rose-500/10' :
                            node.status === 'PENDING' ? 'border-border opacity-60 bg-zinc-50' :
                              'hover:border-primary/25 hover:shadow-md'
                      }`}
                    title="双击配置节点级调度属性"
                  >
                    <div
                      onMouseDown={(e) => !isDebugging && handleNodeMouseDown(e, node.id)}
                      className={`flex w-full items-center justify-between border-b border-border-subtle pb-1.5 ${isDebugging ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
                        }`}
                    >
                      <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${node.status === 'SUCCESS' ? 'bg-emerald-100 text-emerald-700' :
                          node.status === 'RUNNING' ? 'bg-amber-100 text-amber-700' :
                            node.status === 'FAILED' ? 'bg-rose-100 text-rose-700' :
                              'bg-zinc-100 text-muted-foreground'
                        }`}>
                        节点 {node.id}
                      </span>
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold ${node.status === 'SUCCESS' ? 'text-emerald-600' :
                          node.status === 'RUNNING' ? 'text-amber-600' :
                            node.status === 'FAILED' ? 'text-rose-600' :
                              'text-muted-foreground/60'
                        }`}>
                        {node.status === 'RUNNING' && <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />}
                        {node.status === 'SUCCESS' && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                        {node.status === 'FAILED' && <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-ping" />}
                        {schedulerStatusLabel(node.status)}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1">
                      <span className="text-sm font-bold text-foreground truncate" title={node.jobName}>
                        {node.jobName}
                      </span>
                      <div className="flex items-center justify-between mt-0.5">
                        <div className="flex items-center gap-1">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${node.type === 'SQL' ? 'bg-blue-50 text-blue-600 border border-blue-100' : 'bg-amber-50 text-amber-600 border border-amber-100'}`}>
                            {node.type}
                          </span>
                          <span className="text-xs text-muted-foreground font-medium">耗时: {node.duration}</span>
                        </div>
                        {/* 齿轮指示标 */}
                        <div title="双击卡片快速编辑重试与超时" className="shrink-0">
                          <Sliders className="h-3.5 w-3.5 text-muted-foreground/60 hover:text-primary transition-colors" />
                        </div>
                      </div>
                    </div>

                    {/* 锚点 */}
                    {!isDebugging && (
                      <>
                        <div
                          onClick={(e) => handleAnchorClick(e, node.id)}
                          className={`absolute -left-1.5 top-[50px] h-3.5 w-3.5 rounded-full bg-white border flex items-center justify-center cursor-pointer transition-colors shadow-sm ${connectingFromId !== null && connectingFromId !== node.id
                              ? 'border-primary bg-primary/10 hover:bg-primary text-primary hover:text-white'
                              : 'border-border hover:border-primary text-muted-foreground/60'
                            }`}
                          title="作为子依赖节点 (输入端)"
                        >
                          <div className="h-1.5 w-1.5 rounded-full bg-current" />
                        </div>

                        <div
                          onClick={(e) => handleAnchorClick(e, node.id)}
                          className={`absolute -right-1.5 top-[50px] h-3.5 w-3.5 rounded-full bg-white border flex items-center justify-center cursor-pointer transition-colors shadow-sm ${connectingFromId === node.id
                              ? 'border-primary bg-primary text-white'
                              : 'border-border hover:border-primary text-muted-foreground/60'
                            }`}
                          title="拉出连接线 (输出端)"
                        >
                          <Link2 className="h-2 w-2" />
                        </div>
                      </>
                    )}

                    {/* 节点删除 */}
                    {!isDebugging && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setDesignerNodes(prev => prev.filter(n => n.id !== node.id));
                          setDesignerEdges(prev => prev.filter(edge => edge.from !== node.id && edge.to !== node.id));
                          showToast('成功移除了任务节点！');
                        }}
                        className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-white border border-border text-muted-foreground hover:text-rose-600 hover:border-rose-200 flex items-center justify-center shadow-sm opacity-100 transition-opacity"
                        title="从工作流中删除此任务"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="border-t border-border-subtle px-6 py-2 bg-zinc-50/50 flex items-center justify-between text-xs text-muted-foreground font-semibold select-none">
                <span className="flex items-center gap-1">
                  <AlertCircle className="h-3.5 w-3.5 text-primary shrink-0" />
                  调试说明：点击右上角「调试运行」可直接进行 DAG 拓扑模拟，双击任意节点可更改其重试和超时值。
                </span>
              </div>
            </div>
          </div>

          {/* 6. 高保真黑色终端调试日志控制台 */}
          {debugConsoleOpen && (
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 shadow-2xl flex flex-col h-56 font-mono text-xs text-zinc-300 animate-in slide-in-from-bottom-6 duration-300">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-2 select-none shrink-0">
                <div className="flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-amber-500 shrink-0" />
                  <span className="font-bold text-zinc-400">Flink 作业流调度调试控制台</span>
                  {isDebugging ? (
                    <span className="inline-flex items-center gap-1 rounded bg-amber-950/80 border border-amber-800 px-1.5 py-0.2 text-xs text-amber-400 font-bold animate-pulse">
                      运行中
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-950/80 border border-emerald-800 px-1.5 py-0.2 text-xs text-emerald-400 font-bold">
                      已完成
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setDebugLogs([])}
                    className="text-zinc-550 hover:text-zinc-300 transition-colors"
                  >
                    清空日志
                  </button>
                  <button
                    onClick={() => {
                      setDebugConsoleOpen(false);
                      setIsDebugging(false);
                    }}
                    className="text-zinc-550 hover:text-rose-500 transition-colors"
                    title="关闭控制台"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* 日志内容 */}
              <div className="flex-1 overflow-y-auto space-y-1 pr-1 font-mono leading-relaxed select-text">
                {debugLogs.length === 0 ? (
                  <div className="text-zinc-600 italic select-none">等待调试运行开始...</div>
                ) : (
                  debugLogs.map((log, index) => {
                    let colorClass = 'text-zinc-300';
                    if (log.includes('[SUCCESS]')) colorClass = 'text-emerald-400 font-semibold';
                    else if (log.includes('[SYSTEM]')) colorClass = 'text-blue-400 font-bold';
                    else if (log.includes('[INFO]')) colorClass = 'text-zinc-450';
                    else if (log.includes('[WARNING]')) colorClass = 'text-amber-400';
                    else if (log.includes('[ERROR]')) colorClass = 'text-rose-400 font-bold';

                    return (
                      <div key={index} className={colorClass}>
                        {log}
                      </div>
                    );
                  })
                )}
                <div ref={consoleBottomRef} />
              </div>
            </div>
          )}
        </div>
      )}

      {/* 自定义删除确认模态框 */}
      {deleteConfirmOpen && workflowToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/25 p-4 backdrop-blur-[4px] animate-in fade-in duration-200">
          <div className="w-full max-w-sm rounded-xl border border-border-subtle bg-white p-6 shadow-modal animate-in zoom-in-95 duration-200">
            <h3 className="text-base font-bold text-foreground">确认删除工作流</h3>
            <p className="text-sm text-muted-foreground mt-2 leading-relaxed">
              确定要删除工作流 <span className="font-bold text-foreground">“{workflowToDelete.name}”</span> 吗？此操作不可撤销，且会清除其名下的所有依赖连线与定时托管。
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <Button
                onClick={() => {
                  setDeleteConfirmOpen(false);
                  setWorkflowToDelete(null);
                }}
                variant="secondary"
                size="sm"
              >
                取消
              </Button>
              <Button
                onClick={() => {
                  setWorkflowsList(prev => prev.filter(w => w.id !== workflowToDelete.id));
                  setDeleteConfirmOpen(false);
                  setWorkflowToDelete(null);
                  showToast('工作流已成功删除！');
                }}
                variant="primary"
                size="sm"
                className="bg-rose-600 border-rose-750 text-white hover:bg-rose-500 hover:text-white"
              >
                确认删除
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 建议 C: 单任务节点策略配置模态框 (NodeConfigModal) */}
      {nodeConfigModalOpen && nodeToConfig && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/25 p-4 backdrop-blur-[4px] animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-xl border border-border-subtle bg-white p-6 shadow-modal animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Sliders className="h-4.5 w-4.5 text-primary" />
                <h3 className="text-base font-bold text-foreground">节点调度策略配置</h3>
              </div>
              <Badge tone="info" className="text-xs font-bold">节点 ID: {nodeToConfig.id}</Badge>
            </div>

            <div className="space-y-4">
              <Field
                label="原子作业名称"
                value={nodeToConfig.jobName}
                disabled
              />

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">最大容错重试次数</span>
                  <Select
                    value={String(nodeToConfig.maxRetries)}
                    onValueChange={(value) => setNodeToConfig({ ...nodeToConfig, maxRetries: Number(value) })}
                    options={[
                      { label: '0 次 (失败不重试)', value: '0' },
                      { label: '1 次', value: '1' },
                      { label: '3 次 (推荐策略)', value: '3' },
                      { label: '5 次', value: '5' },
                    ]}
                  />
                </div>

                <Field
                  label="重试间隔时长 (秒)"
                  type="number"
                  value={nodeToConfig.retryInterval}
                  onChange={(e) => setNodeToConfig({ ...nodeToConfig, retryInterval: Number(e.target.value) })}
                  min={10}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <Field
                  label="超时判定时间 (分钟)"
                  type="number"
                  value={nodeToConfig.timeoutMinutes}
                  onChange={(e) => setNodeToConfig({ ...nodeToConfig, timeoutMinutes: Number(e.target.value) })}
                  placeholder="0 代表不限"
                  min={0}
                />

                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">超时处理策略</span>
                  <Select
                    value={nodeToConfig.onTimeout}
                    onValueChange={(value) => setNodeToConfig({ ...nodeToConfig, onTimeout: value as WorkflowNode['onTimeout'] })}
                    options={[
                      { label: '仅警报通知 (ALARM)', value: 'ALARM_ONLY' },
                      { label: '警报并自动强杀 (KILL)', value: 'KILL_AND_ALARM' },
                    ]}
                  />
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2.5 border-t border-border-subtle pt-4">
              <Button
                onClick={() => {
                  setNodeConfigModalOpen(false);
                  setNodeToConfig(null);
                }}
                variant="secondary"
                size="sm"
              >
                取消
              </Button>
              <Button
                onClick={handleSaveNodeConfig}
                variant="primary"
                size="sm"
              >
                保存配置
              </Button>
            </div>
          </div>
        </div>
      )}

      <HistoryVersionsModal
        open={historyModalOpen}
        workflow={selectedWorkflow}
        versions={selectedWorkflow ? workflowVersions[selectedWorkflow.id] ?? [] : []}
        onRollback={handleRollbackSnapshot}
        onClose={() => setHistoryModalOpen(false)}
      />

      <SaveVersionModal
        open={saveRemarkModalOpen}
        versionRemark={versionRemark}
        onRemarkChange={setVersionRemark}
        onClose={() => setSaveRemarkModalOpen(false)}
        onConfirm={handleConfirmSaveVersion}
      />

      <ScheduleConfigModal
        open={scheduleModalOpen}
        workflow={workflowToConfig}
        channelsList={channelsList}
        onWorkflowChange={setWorkflowToConfig}
        onClose={() => {
          setScheduleModalOpen(false);
          setWorkflowToConfig(null);
        }}
        onSave={handleSaveScheduleConfig}
      />

      <Modal
        open={createModalOpen}
        onOpenChange={setCreateModalOpen}
        title="新建调度工作流"
        submitLabel="创建"
        onSubmit={handleConfirmCreateWorkflow}
      >
        <div className="space-y-4">
          <Field
            label="工作流名称"
            placeholder="例如：user_log_analysis_workflow"
            value={newWorkflowName}
            onChange={(e) => setNewWorkflowName(e.target.value)}
          />
          <Textarea
            label="描述说明"
            placeholder="请输入此数据调度工作流的具体业务背景和上下游职责..."
            value={newWorkflowDesc}
            onChange={(e) => setNewWorkflowDesc(e.target.value)}
          />
        </div>
      </Modal>

      {/* 右下角浮动 Toast */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-xs font-bold text-emerald-800 shadow-lg animate-in slide-in-from-bottom-4 duration-300">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </main>
  );
}
