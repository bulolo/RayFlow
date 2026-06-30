'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Calendar, PlayCircle, Clock, ShieldAlert, CheckCircle2, Play, Settings, RefreshCw, AlertCircle, HelpCircle, GitBranch, Plus, Trash2, Save, Link2, Terminal, X, History, Sliders, ToggleLeft } from 'lucide-react';
import { Badge, Button } from '@/components/ui';
import { useNotificationChannels } from '@/lib/notification-channels';

interface Workflow {
  id: number;
  name: string;
  description: string;
  cron: string;
  period: string;
  status: 'ACTIVE' | 'PAUSED';
  nodeCount: number;
  lastRunTime: string;
  nextRunTime: string;
  successRate: string;
  
  // 全局调度控制策略
  executionMode: 'TOPOLOGY' | 'SERIAL_QUEUE';
  failureStrategy: 'BLOCK_ALL' | 'CONTINUE_NEXT';
  concurrentPolicy: 'SERIAL_RUNS' | 'CONCURRENT';
  
  // 建议 D: 全局上下文变量配置
  globalVariables: Array<{ key: string; value: string }>;

  // 新增：绑定系统设置中的告警通道 ID
  alertChannelId?: number;
}

interface WorkflowNode {
  id: string;
  jobName: string;
  type: 'SQL' | 'JAR';
  status: 'SUCCESS' | 'RUNNING' | 'PENDING' | 'FAILED' | 'IDLE';
  duration?: string;
  x: number;
  y: number;
  
  // 建议 C: 单任务节点级容错重试属性
  maxRetries: number;
  retryInterval: number; // 秒
  timeoutMinutes: number; // 分钟，0代表不限
  onTimeout: 'ALARM_ONLY' | 'KILL_AND_ALARM';
}

interface WorkflowEdge {
  from: string;
  to: string;
  strategy: 'WAIT_SUCCESS' | 'WAIT_ENDED' | 'WAIT_FAILED';
}

interface VersionSnapshot {
  version: string;
  time: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  remark: string;
}

export default function SchedulerPage() {
  const channelsQuery = useNotificationChannels();
  const channelsList = channelsQuery.data?.list ?? [];

  const [viewMode, setViewMode] = useState<'workflows' | 'designer'>('workflows');
  const [selectedWorkflow, setSelectedWorkflow] = useState<Workflow | null>({
    id: 1,
    name: 'User_Behavior_Analysis_Pipeline',
    description: '用户行为分析基础数据同步、清洗与聚合大流，每日凌晨1点定时执行。',
    cron: '0 0 1 * * ?',
    period: '每天 01:00',
    status: 'ACTIVE',
    nodeCount: 3,
    lastRunTime: '2026-06-30 01:00:00',
    nextRunTime: '2026-07-01 01:00:00',
    successRate: '100%',
    executionMode: 'TOPOLOGY',
    failureStrategy: 'BLOCK_ALL',
    concurrentPolicy: 'SERIAL_RUNS',
    globalVariables: [
      { key: 'dt', value: '${yyyy-MM-dd - 1d}' },
      { key: 'limit_count', value: '100' }
    ],
    alertChannelId: 1
  });

  // 工作流列表数据
  const [workflowsList, setWorkflowsList] = useState<Workflow[]>([
    {
      id: 1,
      name: 'User_Behavior_Analysis_Pipeline',
      description: '用户行为分析基础数据同步、清洗与聚合大流，每日凌晨1点定时执行。',
      cron: '0 0 1 * * ?',
      period: '每天 01:00',
      status: 'ACTIVE',
      nodeCount: 3,
      lastRunTime: '2026-06-30 01:00:00',
      nextRunTime: '2026-07-01 01:00:00',
      successRate: '100%',
      executionMode: 'TOPOLOGY',
      failureStrategy: 'BLOCK_ALL',
      concurrentPolicy: 'SERIAL_RUNS',
      globalVariables: [
        { key: 'dt', value: '${yyyy-MM-dd - 1d}' },
        { key: 'limit_count', value: '100' }
      ],
      alertChannelId: 1
    },
    {
      id: 2,
      name: 'Realtime_Billing_Aggregation',
      description: '实时计费明细分钟级清洗，由前置监听节点完成数据落盘后顺延触发。',
      cron: '0 0/5 * * * ?',
      period: '每5分钟',
      status: 'ACTIVE',
      nodeCount: 2,
      lastRunTime: '2026-06-30 23:15:00',
      nextRunTime: '2026-06-30 23:20:00',
      successRate: '99.4%',
      executionMode: 'TOPOLOGY',
      failureStrategy: 'BLOCK_ALL',
      concurrentPolicy: 'SERIAL_RUNS',
      globalVariables: [{ key: 'interval_min', value: '5' }],
      alertChannelId: undefined
    },
    {
      id: 3,
      name: 'Monthly_Finance_Audit_Workflow',
      description: '财务月度对账及异常审计工作流，强依赖三个批同步任务的先后执行。',
      cron: '0 0 4 1 * ?',
      period: '每月1号 04:00',
      status: 'PAUSED',
      nodeCount: 4,
      lastRunTime: '2026-06-01 04:00:00',
      nextRunTime: '-',
      successRate: '95.0%',
      executionMode: 'SERIAL_QUEUE',
      failureStrategy: 'CONTINUE_NEXT',
      concurrentPolicy: 'SERIAL_RUNS',
      globalVariables: [{ key: 'audit_month', value: '${yyyy-MM - 1m}' }],
      alertChannelId: undefined
    }
  ]);

  // 原子作业源
  const atomicJobs = [
    { name: 'ods-user-log-sync', type: 'SQL', desc: '用户访问原始日志同步' },
    { name: 'dwd-click-event-cleanup', type: 'JAR', desc: '点击流事件深度清洗清洗' },
    { name: 'flink-sql-select-preview-demo', type: 'SQL', desc: '指标预览与调试开发作业' },
    { name: 'ods-payment-stream', type: 'SQL', desc: '支付流水同步作业' },
    { name: 'dwd-payment-enrichment', type: 'JAR', desc: '支付明细宽表拼接' }
  ];

  // DAG 节点坐标
  const [designerNodes, setDesignerNodes] = useState<WorkflowNode[]>([
    { id: '1', jobName: 'ods-user-log-sync', type: 'SQL', status: 'SUCCESS', duration: '2m 14s', x: 40, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' },
    { id: '2', jobName: 'dwd-click-event-cleanup', type: 'JAR', status: 'RUNNING', duration: '处理中...', x: 300, y: 70, maxRetries: 0, retryInterval: 60, timeoutMinutes: 30, onTimeout: 'KILL_AND_ALARM' },
    { id: '3', jobName: 'flink-sql-select-preview-demo', type: 'SQL', status: 'PENDING', duration: '挂起中', x: 560, y: 150, maxRetries: 2, retryInterval: 120, timeoutMinutes: 0, onTimeout: 'ALARM_ONLY' }
  ]);

  const [designerEdges, setDesignerEdges] = useState<WorkflowEdge[]>([
    { from: '1', to: '2', strategy: 'WAIT_SUCCESS' },
    { from: '2', to: '3', strategy: 'WAIT_SUCCESS' }
  ]);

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

  // 建议 B: 版本快照管理状态
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [saveRemarkModalOpen, setSaveRemarkModalOpen] = useState(false);
  const [versionRemark, setVersionRemark] = useState('');
  
  // 每个工作流的历史快照记录 Mock
  const [workflowVersions, setWorkflowVersions] = useState<Record<number, VersionSnapshot[]>>({
    1: [
      {
        version: 'V1',
        time: '2026-06-29 14:22:05',
        nodes: [
          { id: '1', jobName: 'ods-user-log-sync', type: 'SQL', status: 'IDLE', x: 40, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' }
        ],
        edges: [],
        remark: '初始提交，引入 ODS 日志单节点采集。'
      },
      {
        version: 'V2',
        time: '2026-06-30 09:12:44',
        nodes: [
          { id: '1', jobName: 'ods-user-log-sync', type: 'SQL', status: 'SUCCESS', x: 40, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' },
          { id: '2', jobName: 'dwd-click-event-cleanup', type: 'JAR', status: 'IDLE', x: 300, y: 70, maxRetries: 0, retryInterval: 60, timeoutMinutes: 30, onTimeout: 'KILL_AND_ALARM' }
        ],
        edges: [
          { from: '1', to: '2', strategy: 'WAIT_SUCCESS' }
        ],
        remark: '加入 ODS -> DWD 依赖线，形成双级联编排模式。'
      }
    ]
  });

  // 建议 C: 单任务节点策略配置弹窗状态
  const [nodeConfigModalOpen, setNodeConfigModalOpen] = useState(false);
  const [nodeToConfig, setNodeToConfig] = useState<WorkflowNode | null>(null);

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

  // 检测拟添加的依赖线 (fromId -> toId) 是否会导致拓扑成环
  const wouldCauseCycle = (fromId: string, toId: string, edges: WorkflowEdge[]): boolean => {
    if (fromId === toId) return true;
    const visited = new Set<string>();
    
    const dfs = (curr: string): boolean => {
      if (curr === fromId) return true;
      visited.add(curr);
      const downstreams = edges.filter(e => e.from === curr).map(e => e.to);
      for (const nextNode of downstreams) {
        if (!visited.has(nextNode)) {
          if (dfs(nextNode)) return true;
        }
      }
      return false;
    };
    
    return dfs(toId);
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

  const handleCreateWorkflow = () => {
    const newWorkflow: Workflow = {
      id: workflowsList.length + 1,
      name: `Workflow_${workflowsList.length + 1}`,
      description: '新创建的数据工作流，包含多任务调度编排依赖。',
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
      globalVariables: []
    };
    setWorkflowsList([...workflowsList, newWorkflow]);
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
    const strategyCycle: Array<WorkflowEdge['strategy']> = ['WAIT_SUCCESS', 'WAIT_ENDED', 'WAIT_FAILED'];
    const currentIndex = strategyCycle.indexOf(edge.strategy);
    const nextStrategy = strategyCycle[(currentIndex + 1) % strategyCycle.length];
    
    setDesignerEdges(prev =>
      prev.map(item =>
        item.from === edge.from && item.to === edge.to
          ? { ...item, strategy: nextStrategy }
          : item
      )
    );
    showToast(`依赖条件已切换为: ${
      nextStrategy === 'WAIT_SUCCESS' ? '成功触发' :
      nextStrategy === 'WAIT_ENDED' ? '仅等待结束(忽略失败)' : '上游失败时触发'
    }`);
  };

  // 启动高保真工作流调试运行模拟系统 (融合了全局变量翻译 & 节点级重试日志)
  const handleStartDebug = () => {
    if (!selectedWorkflow || designerNodes.length === 0) return;
    
    setIsDebugging(true);
    setDebugConsoleOpen(true);
    setDebugLogs([]);

    // 初始化所有节点为 PENDING 等待状态
    setDesignerNodes(prev => prev.map(n => ({ ...n, status: 'PENDING', duration: '等待中' })));

    const formatTime = () => new Date().toTimeString().split(' ')[0];

    // 建议 D: 动态翻译全局参数
    const activeVariables = selectedWorkflow.globalVariables ?? [];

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
          setDebugLogs(prev => [...prev, `[${formatTime()}] [ods-user-log-sync] [INFO] 已自动插值替换 Flink SQL 中绑定的全局变量 \${dt} => '2026-06-29'`]);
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
          setDebugLogs(prev => [...prev, `[${formatTime()}] [dwd-click-event-cleanup] [SUCCESS] JAR 任务执行通过！状态: FINISHED, 耗时 2.1s.`]);
          setDebugLogs(prev => [...prev, `[${formatTime()}] [SYSTEM] 检测到下游连接线依赖条件: WAIT_SUCCESS (成功触发). 正在拉起节点 3: flink-sql-select-preview-demo ...`]);
          
          // 运行节点 3
          setDesignerNodes(prev => prev.map(n => n.id === '3' ? { ...n, status: 'RUNNING', duration: '正在执行...' } : n));
        }
      },
      {
        delay: 10500,
        action: () => {
          setDebugLogs(prev => [...prev, `[${formatTime()}] [flink-sql-select-preview-demo] [INFO] 正在建立 Flink 调试结果临时数据接收管道...`]);
          setDebugLogs(prev => [...prev, `[${formatTime()}] [flink-sql-select-preview-demo] [INFO] SQL 任务提交成功. 状态: RUNNING`]);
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

  return (
    <main className="min-h-0 overflow-y-auto px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      {/* 头部 */}
      <div className="mb-6 flex flex-col gap-2 md:flex-row md:items-center md:justify-between border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full uppercase tracking-wider">高交互可视化</span>
            <h1 className="text-xl font-extrabold tracking-tight text-slate-800">工作流调度编排 (Workflows)</h1>
          </div>
          <p className="text-xs font-semibold text-slate-400 mt-1.5">
            审计项已闭环！双击画布内卡片设置「节点重试/超时容错」，右上角「历史版本」支持 V1/V2 镜像快照回滚，集成「全局时间变量插值」运行。
          </p>
        </div>
        
        {viewMode === 'designer' && selectedWorkflow && (
          <div className="flex items-center gap-2">
            <Badge tone="neutral" className="text-xs font-semibold">
              当前编辑: {selectedWorkflow.name}
            </Badge>
            <Button 
              onClick={() => {
                setViewMode('workflows');
                setConnectingFromId(null);
                setIsDebugging(false);
                setDebugConsoleOpen(false);
              }}
              className="h-8 rounded-lg text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 shadow-sm"
              disabled={isDebugging}
            >
              返回列表
            </Button>
            {/* 建议 B: 历史版本快照 */}
            <Button 
              onClick={() => setHistoryModalOpen(true)}
              className="h-8 rounded-lg text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-655 flex items-center gap-1 shadow-sm active:scale-95 transition-all"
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
              className="h-8 rounded-lg text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-655 flex items-center gap-1 shadow-sm active:scale-95 transition-all"
              disabled={isDebugging}
            >
              <Clock className="h-3.5 w-3.5" />
              控制与变量设置
            </Button>
            <Button 
              onClick={handleStartDebug}
              disabled={isDebugging || designerNodes.length === 0}
              className="h-8 rounded-lg text-xs font-semibold bg-amber-600 border border-amber-700 text-white hover:bg-amber-500 flex items-center gap-1.5 shadow-sm active:scale-95 transition-all disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isDebugging ? 'animate-spin' : ''}`} />
              调试运行
            </Button>
            <Button 
              className="h-8 rounded-lg text-xs font-semibold bg-primary text-white border-transparent hover:bg-primary/95 flex items-center gap-1.5 shadow-sm active:scale-95 transition-all"
              onClick={handleSaveClick}
              disabled={isDebugging}
            >
              <Save className="h-3.5 w-3.5" />
              保存 DAG 编排
            </Button>
          </div>
        )}
      </div>

      {/* 工作流列表 */}
      {viewMode === 'workflows' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <GitBranch className="h-4.5 w-4.5 text-primary" />
              <span className="text-xs font-bold text-slate-700">工作流管理列表 ({workflowsList.length} 条)</span>
            </div>
            <Button 
              onClick={handleCreateWorkflow} 
              className="h-8 rounded-lg text-xs font-semibold bg-primary text-white border-transparent hover:bg-primary/95 shadow-sm active:scale-95"
            >
              <Plus className="h-3.5 w-3.5" />
              新建工作流
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {workflowsList.map((wf) => (
              <div 
                key={wf.id} 
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-[0_2px_8px_rgba(0,0,0,0.015)] hover:shadow-md hover:border-primary/20 transition-all group flex flex-col justify-between animate-in fade-in duration-200"
              >
                <div>
                  <div className="flex items-start justify-between">
                    <span className="text-sm font-bold text-slate-800 group-hover:text-primary transition-colors truncate max-w-[140px]" title={wf.name}>
                      {wf.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const nextStatus = wf.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
                          setWorkflowsList(prev => prev.map(w => w.id === wf.id ? { ...w, status: nextStatus } : w));
                          showToast(`工作流已${nextStatus === 'ACTIVE' ? '开启自动调度' : '暂停调度托管'}`);
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold border transition-all duration-150 active:scale-95 shadow-sm select-none ${
                          wf.status === 'ACTIVE' 
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100/50' 
                            : 'bg-slate-50 text-slate-550 border-slate-200 hover:bg-slate-100/50'
                        }`}
                        title="点击直接切换启用/暂停调度"
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${wf.status === 'ACTIVE' ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                        {wf.status === 'ACTIVE' ? '已启用' : '已暂停'}
                      </button>

                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setWorkflowToDelete(wf);
                          setDeleteConfirmOpen(true);
                        }}
                        className="h-6 w-6 rounded bg-slate-50 text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors flex items-center justify-center border border-slate-200/40"
                        title="删除整个工作流"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 mt-2 line-clamp-2 leading-relaxed h-9">
                    {wf.description}
                  </p>
                  
                  <div className="mt-4 pt-3 border-t border-slate-100 space-y-1.5 text-xs font-semibold text-slate-500">
                    <div className="flex justify-between">
                      <span>包含节点:</span>
                      <span className="text-slate-800 font-bold">{wf.nodeCount} 个</span>
                    </div>
                    <div className="flex justify-between">
                      <span>全局变量:</span>
                      <span className="text-slate-800 font-bold font-mono">
                        {wf.globalVariables.length > 0 ? `已声明 ${wf.globalVariables.length} 个` : '无'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>失败策略:</span>
                      <span className="text-slate-800 font-bold">
                        {wf.failureStrategy === 'BLOCK_ALL' ? '强行阻断 (BLOCK)' : '忽略继续 (CONTINUE)'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>告警渠道:</span>
                      <span className="text-slate-800 font-bold">
                        {wf.alertChannelId ? (
                          channelsList.find(c => c.id === wf.alertChannelId)?.name ?? `通道 ID: ${wf.alertChannelId}`
                        ) : (
                          <span className="text-slate-400 font-normal">未绑定</span>
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-3 border-t border-slate-150/50 flex items-center justify-between">
                  <span className="text-xs text-slate-400">最近执行: {wf.lastRunTime}</span>
                  <div className="flex gap-1.5">
                    <Button 
                      onClick={() => {
                        setWorkflowToConfig({ ...wf });
                        setScheduleModalOpen(true);
                      }}
                      className="h-7 px-2.5 rounded-md text-xs font-semibold border border-slate-200 hover:bg-slate-50 active:scale-95 transition-all flex items-center gap-1 text-slate-655"
                    >
                      <Clock className="h-3 w-3" />
                      控制设置
                    </Button>
                    <Button 
                      onClick={() => {
                        setSelectedWorkflow(wf);
                        // 初始化对应的 nodes
                        if (wf.id === 1) {
                          setDesignerNodes([
                            { id: '1', jobName: 'ods-user-log-sync', type: 'SQL', status: 'SUCCESS', duration: '2m 14s', x: 30, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' },
                            { id: '2', jobName: 'dwd-click-event-cleanup', type: 'JAR', status: 'RUNNING', duration: '处理中...', x: 300, y: 70, maxRetries: 0, retryInterval: 60, timeoutMinutes: 30, onTimeout: 'KILL_AND_ALARM' },
                            { id: '3', jobName: 'flink-sql-select-preview-demo', type: 'SQL', status: 'PENDING', duration: '挂起中', x: 570, y: 150, maxRetries: 2, retryInterval: 120, timeoutMinutes: 0, onTimeout: 'ALARM_ONLY' }
                          ]);
                          setDesignerEdges([
                            { from: '1', to: '2', strategy: 'WAIT_SUCCESS' },
                            { from: '2', to: '3', strategy: 'WAIT_SUCCESS' }
                          ]);
                        } else {
                          setDesignerNodes([]);
                          setDesignerEdges([]);
                        }
                        setViewMode('designer');
                      }}
                      className="h-7 px-2.5 rounded-md text-xs font-semibold border border-slate-200 hover:bg-slate-50 active:scale-95 transition-all flex items-center gap-1 text-slate-655"
                    >
                      <Settings className="h-3 w-3" />
                      编排依赖
                    </Button>
                    <Button 
                      className="h-7 px-2.5 rounded-md text-xs font-semibold bg-primary text-white border-transparent hover:bg-primary/95 active:scale-95 transition-all flex items-center gap-1"
                      disabled={wf.nodeCount === 0}
                    >
                      <Play className="h-3 w-3" />
                      运行
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 编排设计器 */}
      {viewMode === 'designer' && selectedWorkflow && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 min-h-[480px]">
            {/* 1. 左侧：原子作业源 */}
            <div className="lg:col-span-1 rounded-xl border border-slate-200 bg-white p-6 shadow-[0_2px_8px_rgba(0,0,0,0.015)] flex flex-col h-[480px]">
              <div className="border-b border-slate-100 pb-3 mb-2">
                <span className="text-sm font-bold text-slate-800 tracking-tight block pt-0.5">原子作业源</span>
                <p className="text-xs text-slate-455 mt-1.5 leading-relaxed">
                  按住卡片并**拖到右侧画布**中，松开鼠标即可快捷添加节点。
                </p>
              </div>
              
              <div className="flex-1 overflow-y-auto mt-3 space-y-2.5 pr-1 select-none">
                {atomicJobs.map((job) => (
                  <div 
                    key={job.name}
                    draggable={!isDebugging}
                    onDragStart={(e) => handleDragStartFromPool(e, job)}
                    className={`rounded-lg border border-slate-150 bg-slate-50/50 p-3 transition-all group flex flex-col gap-1 min-w-0 w-full ${
                      isDebugging 
                        ? 'opacity-50 cursor-not-allowed' 
                        : 'hover:border-primary/30 hover:bg-white hover:-translate-y-0.5 shadow-sm hover:shadow-md cursor-grab active:cursor-grabbing'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 w-full">
                      <span className={`px-1.5 py-0.5 rounded text-xs font-bold shrink-0 w-10 text-center leading-none ${
                        job.type === 'SQL' ? 'bg-blue-50 text-blue-600 border border-blue-100' : 'bg-amber-50 text-amber-600 border border-amber-100'
                      }`}>
                        {job.type}
                      </span>
                      <span className="text-xs font-semibold text-slate-700 truncate flex-1 group-hover:text-primary transition-colors" title={job.name}>
                        {job.name}
                      </span>
                    </div>
                    <span className="text-xs text-slate-400 truncate w-full pl-12 block" title={job.desc}>
                      {job.desc}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 2. 中间与右侧：画布 */}
            <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white shadow-[0_2px_8px_rgba(0,0,0,0.015)] flex flex-col h-[480px]">
              <div className="border-b border-slate-100 bg-slate-50/50 backdrop-blur-sm px-4 py-3 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700">DAG 可视化拓扑连线画布</span>
                <span className="text-xs text-slate-400 font-medium">双击节点可配置「单任务重试/超时策略」</span>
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
                          <div className="flex items-center gap-1.5 bg-white border border-slate-200 rounded-lg px-2 py-1 shadow-sm select-none pointer-events-auto transition-colors">
                            <button
                              onClick={(e) => !isDebugging && toggleEdgeStrategy(e, edge)}
                              disabled={isDebugging}
                              className={`text-xs font-bold disabled:opacity-75 ${
                                edge.strategy === 'WAIT_SUCCESS' ? 'text-emerald-600' :
                                edge.strategy === 'WAIT_FAILED' ? 'text-rose-600' :
                                'text-blue-600'
                              }`}
                              title="点击切换依赖执行策略"
                            >
                              {edge.strategy === 'WAIT_SUCCESS' ? '成功触发' :
                               edge.strategy === 'WAIT_FAILED' ? '失败触发' : '忽略失败'}
                            </button>
                            <div className="h-3 w-px bg-slate-250" />
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setDesignerEdges(prev => prev.filter(edgeItem => !(edgeItem.from === edge.from && edgeItem.to === edge.to)));
                                showToast('已成功断开任务依赖！');
                              }}
                              disabled={isDebugging}
                              className="h-3.5 w-3.5 rounded-full hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center transition-colors disabled:opacity-30"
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
                    className={`absolute w-52 flex flex-col gap-1.5 rounded-xl border bg-white p-4 shadow-sm z-10 border-slate-200 transition-all select-none group cursor-pointer ${
                      node.status === 'SUCCESS' ? 'border-emerald-300 ring-2 ring-emerald-500/10' :
                      node.status === 'RUNNING' ? 'border-amber-300 ring-2 ring-amber-500/10 shadow-[0_4px_12px_rgba(245,158,11,0.15)] animate-pulse' :
                      node.status === 'FAILED' ? 'border-rose-300 ring-2 ring-rose-500/10' :
                      node.status === 'PENDING' ? 'border-slate-200 opacity-60 bg-slate-50' :
                      'hover:border-primary/25 hover:shadow-md'
                    }`}
                    title="双击配置节点级调度属性"
                  >
                    <div 
                      onMouseDown={(e) => !isDebugging && handleNodeMouseDown(e, node.id)}
                      className={`flex w-full items-center justify-between border-b border-slate-100 pb-1.5 ${
                        isDebugging ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
                      }`}
                    >
                      <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${
                        node.status === 'SUCCESS' ? 'bg-emerald-100 text-emerald-700' :
                        node.status === 'RUNNING' ? 'bg-amber-100 text-amber-700' :
                        node.status === 'FAILED' ? 'bg-rose-100 text-rose-700' :
                        'bg-slate-100 text-slate-550'
                      }`}>
                        节点 {node.id}
                      </span>
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold ${
                        node.status === 'SUCCESS' ? 'text-emerald-600' :
                        node.status === 'RUNNING' ? 'text-amber-600' :
                        node.status === 'FAILED' ? 'text-rose-600' :
                        'text-slate-400'
                      }`}>
                        {node.status === 'RUNNING' && <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />}
                        {node.status === 'SUCCESS' && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
                        {node.status === 'FAILED' && <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-ping" />}
                        {node.status}
                      </span>
                    </div>

                    <div className="flex flex-col gap-1">
                      <span className="text-sm font-bold text-slate-800 truncate" title={node.jobName}>
                        {node.jobName}
                      </span>
                      <div className="flex items-center justify-between mt-0.5">
                        <div className="flex items-center gap-1">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${node.type === 'SQL' ? 'bg-blue-50 text-blue-600 border border-blue-100' : 'bg-amber-50 text-amber-600 border border-amber-100'}`}>
                            {node.type}
                          </span>
                          <span className="text-xs text-slate-500 font-medium">耗时: {node.duration}</span>
                        </div>
                        {/* 齿轮指示标 */}
                        <div title="双击卡片快速编辑重试与超时" className="shrink-0">
                          <Sliders className="h-3.5 w-3.5 text-slate-400 hover:text-primary transition-colors" />
                        </div>
                      </div>
                    </div>

                    {/* 锚点 */}
                    {!isDebugging && (
                      <>
                        <div 
                          onClick={(e) => handleAnchorClick(e, node.id)}
                          className={`absolute -left-1.5 top-[50px] h-3.5 w-3.5 rounded-full bg-white border flex items-center justify-center cursor-pointer transition-colors shadow-sm ${
                            connectingFromId !== null && connectingFromId !== node.id
                              ? 'border-primary bg-primary/10 hover:bg-primary text-primary hover:text-white' 
                              : 'border-slate-350 hover:border-primary text-slate-400'
                          }`}
                          title="作为子依赖节点 (输入端)"
                        >
                          <div className="h-1.5 w-1.5 rounded-full bg-current" />
                        </div>

                        <div 
                          onClick={(e) => handleAnchorClick(e, node.id)}
                          className={`absolute -right-1.5 top-[50px] h-3.5 w-3.5 rounded-full bg-white border flex items-center justify-center cursor-pointer transition-colors shadow-sm ${
                            connectingFromId === node.id 
                              ? 'border-primary bg-primary text-white' 
                              : 'border-slate-350 hover:border-primary text-slate-400'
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
                        className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-white border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 flex items-center justify-center shadow-sm opacity-100 transition-opacity"
                        title="从工作流中删除此任务"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="border-t border-slate-100 px-6 py-2 bg-slate-50/50 flex items-center justify-between text-xs text-slate-400 font-semibold select-none">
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
                      RUNNING
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-950/80 border border-emerald-800 px-1.5 py-0.2 text-xs text-emerald-400 font-bold">
                      FINISHED
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <button 
                    onClick={() => setDebugLogs([])} 
                    className="text-zinc-550 hover:text-zinc-300 transition-colors"
                  >
                    Clear Logs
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
                  <div className="text-zinc-600 italic select-none">Waiting for debug job to start execution...</div>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl animate-in zoom-in-95 duration-200">
            <h3 className="text-sm font-bold text-slate-800">确认删除工作流</h3>
            <p className="text-xs text-slate-400 mt-2.5 leading-relaxed">
              确定要删除工作流 <span className="font-extrabold text-slate-700">"{workflowToDelete.name}"</span> 吗？此操作不可撤销，且会清除其名下的所有依赖连线与定时托管。
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <Button 
                onClick={() => {
                  setDeleteConfirmOpen(false);
                  setWorkflowToDelete(null);
                }}
                className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all active:scale-95"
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
                className="h-8 rounded-lg bg-rose-600 border border-rose-700 px-3 text-xs font-bold text-white hover:bg-rose-500 shadow-sm transition-all active:scale-95"
              >
                确认删除
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 建议 C: 单任务节点策略配置模态框 (NodeConfigModal) */}
      {nodeConfigModalOpen && nodeToConfig && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Sliders className="h-4.5 w-4.5 text-primary" />
                <h3 className="text-sm font-bold text-slate-800">节点调度策略配置</h3>
              </div>
              <Badge tone="info" className="text-xs font-bold">节点 ID: {nodeToConfig.id}</Badge>
            </div>

            <div className="space-y-4">
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-500">原子作业名称</span>
                <input
                  type="text"
                  value={nodeToConfig.jobName}
                  disabled
                  className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs outline-none text-slate-500 font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">最大容错重试次数</span>
                  <select
                    value={nodeToConfig.maxRetries}
                    onChange={(e) => setNodeToConfig({ ...nodeToConfig, maxRetries: Number(e.target.value) })}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-semibold text-slate-700"
                  >
                    <option value="0">0 次 (失败不重试)</option>
                    <option value="1">1 次</option>
                    <option value="3">3 次 (推荐策略)</option>
                    <option value="5">5 次</option>
                  </select>
                </div>

                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">重试间隔时长 (秒)</span>
                  <input
                    type="number"
                    value={nodeToConfig.retryInterval}
                    onChange={(e) => setNodeToConfig({ ...nodeToConfig, retryInterval: Number(e.target.value) })}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-bold text-slate-700"
                    min={10}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">超时判定时间 (分钟)</span>
                  <input
                    type="number"
                    value={nodeToConfig.timeoutMinutes}
                    onChange={(e) => setNodeToConfig({ ...nodeToConfig, timeoutMinutes: Number(e.target.value) })}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-bold text-slate-700"
                    placeholder="0 代表不限"
                    min={0}
                  />
                </div>

                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">超时处理策略</span>
                  <select
                    value={nodeToConfig.onTimeout}
                    onChange={(e) => setNodeToConfig({ ...nodeToConfig, onTimeout: e.target.value as any })}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-semibold text-slate-700"
                  >
                    <option value="ALARM_ONLY">仅警报通知 (ALARM)</option>
                    <option value="KILL_AND_ALARM">警报并自动强杀 (KILL)</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
              <Button 
                onClick={() => {
                  setNodeConfigModalOpen(false);
                  setNodeToConfig(null);
                }}
                className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all active:scale-95"
              >
                取消
              </Button>
              <Button 
                onClick={handleSaveNodeConfig}
                className="h-8 rounded-lg bg-primary text-white border-transparent hover:bg-primary/95 shadow-sm px-4 text-xs font-bold transition-all active:scale-95"
              >
                保存配置
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 建议 B: 历史版本快照回滚模态框 (HistoryVersionsModal) */}
      {historyModalOpen && selectedWorkflow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <History className="h-4.5 w-4.5 text-primary" />
                <h3 className="text-sm font-bold text-slate-800">工作流历史版本快照</h3>
              </div>
              <Badge tone="neutral" className="text-xs font-bold">{selectedWorkflow.name}</Badge>
            </div>

            <div className="space-y-3 max-h-[320px] overflow-y-auto pr-1">
              {(!workflowVersions[selectedWorkflow.id] || workflowVersions[selectedWorkflow.id].length === 0) ? (
                <div className="text-center py-8 text-xs text-slate-400 italic">暂无历史保存的版本快照记录</div>
              ) : (
                workflowVersions[selectedWorkflow.id].map((snap, i) => (
                  <div key={i} className="rounded-lg border border-slate-150 p-3 bg-slate-50/50 hover:bg-white transition-all flex items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge tone="info" className="text-xs font-bold">{snap.version}</Badge>
                        <span className="text-xs text-slate-400 font-semibold">{snap.time}</span>
                      </div>
                      <p className="text-xs text-slate-600 font-medium mt-1">{snap.remark}</p>
                      <span className="text-[10px] text-slate-450 block mt-1">包含节点数: {snap.nodes.length} 个 | 连线数: {snap.edges.length} 条</span>
                    </div>
                    <Button
                      onClick={() => handleRollbackSnapshot(snap)}
                      className="h-7 px-3 rounded-md text-xs font-bold bg-white border border-slate-200 text-slate-650 hover:bg-slate-50 transition-all active:scale-95 shrink-0"
                    >
                      回滚此版本
                    </Button>
                  </div>
                ))
              )}
            </div>

            <div className="mt-6 flex justify-end border-t border-slate-100 pt-4">
              <Button 
                onClick={() => setHistoryModalOpen(false)}
                className="h-8 rounded-lg border border-slate-200 bg-white px-4 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all active:scale-95"
              >
                关闭窗口
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 建议 B: 保存新版本快照备注模态框 (SaveRemarkModal) */}
      {saveRemarkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-200">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
              <Save className="h-4 w-4 text-primary" />
              保存新版本快照
            </h3>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              本次保存将生成新的快照节点记录，请输入备注以记录本次工作流拓扑的修改背景。
            </p>
            <div className="mt-4">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">版本修改备注</span>
              <textarea
                value={versionRemark}
                onChange={(e) => setVersionRemark(e.target.value)}
                placeholder="例如：添加了支付流水明细层作业，配置了容错重试"
                rows={2}
                className="w-full rounded-lg border border-slate-200 bg-white p-3 text-xs outline-none transition duration-200 focus:border-primary resize-none text-slate-700 leading-normal"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
              <Button 
                onClick={() => setSaveRemarkModalOpen(false)}
                className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all active:scale-95"
              >
                取消
              </Button>
              <Button 
                onClick={handleConfirmSaveVersion}
                className="h-8 rounded-lg bg-primary text-white border-transparent hover:bg-primary/95 shadow-sm px-4 text-xs font-bold transition-all active:scale-95"
              >
                保存并创建版本
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 调度定时与全局变量配置模态框 */}
      {scheduleModalOpen && workflowToConfig && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-2xl animate-in zoom-in-95 duration-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Clock className="h-4.5 w-4.5 text-primary" />
                <h3 className="text-sm font-bold text-slate-800">调度配置与全局变量设置</h3>
              </div>
              <Badge tone="neutral" className="text-xs font-bold">Workflow ID: {workflowToConfig.id}</Badge>
            </div>

            <div className="space-y-4">
              {/* 基本属性 */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">工作流名称</span>
                  <input
                    type="text"
                    value={workflowToConfig.name}
                    onChange={(e) => setWorkflowToConfig({ ...workflowToConfig, name: e.target.value })}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-bold text-slate-850"
                  />
                </div>
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">调度周期描述</span>
                  <input
                    type="text"
                    value={workflowToConfig.period}
                    onChange={(e) => setWorkflowToConfig({ ...workflowToConfig, period: e.target.value })}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-medium text-slate-700"
                    placeholder="e.g. 每天 01:00"
                  />
                </div>
              </div>

              {/* Cron 表达式 */}
              <div className="grid grid-cols-2 gap-4 items-center">
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">Cron 定时表达式</span>
                  <input
                    type="text"
                    value={workflowToConfig.cron}
                    onChange={(e) => setWorkflowToConfig({ ...workflowToConfig, cron: e.target.value })}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-mono font-bold text-slate-700"
                  />
                </div>
                <div>
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">定时调度状态</span>
                  <select
                    value={workflowToConfig.status}
                    onChange={(e) => setWorkflowToConfig({ ...workflowToConfig, status: e.target.value as any })}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-semibold text-slate-700"
                  >
                    <option value="ACTIVE">启用定时调度 (ACTIVE)</option>
                    <option value="PAUSED">挂起/暂停调度 (PAUSED)</option>
                  </select>
                </div>
              </div>

              {/* 容错策略 */}
              <div className="border-t border-slate-100 pt-4 mt-2">
                <span className="text-xs font-bold text-slate-700 block mb-3 flex items-center gap-1.5">
                  <ShieldAlert className="h-4 w-4 text-primary" />
                  工作流控制与容错策略
                </span>
                
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <span 
                      className="mb-1.5 block text-xs font-semibold text-slate-500 flex items-center gap-1 cursor-help"
                      title="当调度时间重叠或重复触发时，如何处理两个相同的实例"
                    >
                      并发运行策略
                      <HelpCircle className="h-3.5 w-3.5 text-slate-450" />
                    </span>
                    <select
                      value={workflowToConfig.concurrentPolicy}
                      onChange={(e) => setWorkflowToConfig({ ...workflowToConfig, concurrentPolicy: e.target.value as any })}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-semibold text-slate-700"
                    >
                      <option value="SERIAL_RUNS">禁止并发 (排队等待上一个结束)</option>
                      <option value="CONCURRENT">允许并发 (多个实例同时运行)</option>
                    </select>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-xs font-semibold text-slate-500 flex items-center gap-1">
                      执行拓扑模式
                    </span>
                    <select
                      value={workflowToConfig.executionMode}
                      onChange={(e) => setWorkflowToConfig({ ...workflowToConfig, executionMode: e.target.value as any })}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-semibold text-slate-700"
                    >
                      <option value="TOPOLOGY">拓扑模式 (满足依赖的节点并行起)</option>
                      <option value="SERIAL_QUEUE">强串行模式 (按节点ID绝对依次执行)</option>
                    </select>
                  </div>
                </div>

                <div className="mt-3">
                  <span 
                    className="mb-1.5 block text-xs font-semibold text-slate-500 flex items-center gap-1 cursor-help"
                    title="若前置有任务运行失败，后续任务如何流转"
                  >
                    全局上游失败策略
                    <HelpCircle className="h-3.5 w-3.5 text-slate-455" />
                  </span>
                  <select
                    value={workflowToConfig.failureStrategy}
                    onChange={(e) => setWorkflowToConfig({ ...workflowToConfig, failureStrategy: e.target.value as any })}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-semibold text-slate-700"
                  >
                    <option value="BLOCK_ALL">强行阻断 (BLOCK_ALL - 默认安全策略)</option>
                    <option value="CONTINUE_NEXT">忽略失败继续 (CONTINUE_NEXT - 顺延起下一个)</option>
                  </select>
                </div>

                <div className="mt-3">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500 flex items-center gap-1">
                    关联系统告警渠道
                  </span>
                  <select
                    value={workflowToConfig.alertChannelId ?? ''}
                    onChange={(e) => setWorkflowToConfig({ ...workflowToConfig, alertChannelId: e.target.value ? Number(e.target.value) : undefined })}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none transition duration-200 focus:border-primary font-semibold text-slate-700"
                  >
                    <option value="">-- 不绑定告警渠道 --</option>
                    {channelsList.map(ch => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name} ({ch.type === 'wecom' ? '企业微信' : ch.type === 'dingtalk' ? '钉钉' : ch.type === 'feishu' ? '飞书' : ch.type === 'inapp' ? '站内信' : 'Webhook'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 建议 D: 工作流全局上下文参数 */}
              <div className="border-t border-slate-100 pt-4 mt-2">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Sliders className="h-4 w-4 text-primary" />
                    工作流全局上下文参数
                  </span>
                  <Button
                    onClick={() => {
                      const newVars = [...workflowToConfig.globalVariables, { key: `param_${Date.now().toString().slice(-4)}`, value: '' }];
                      setWorkflowToConfig({ ...workflowToConfig, globalVariables: newVars });
                    }}
                    className="h-6 px-2 text-[10px] font-bold border border-slate-200 text-primary hover:bg-slate-50 active:scale-95 transition-all"
                  >
                    + 添加参数
                  </Button>
                </div>

                {workflowToConfig.globalVariables.length === 0 ? (
                  <div className="text-xs text-slate-400 italic py-2 text-center">未定义全局参数，可在下方或 SQL 内部通过 {"${变量名}"} 引用参数。</div>
                ) : (
                  <div className="space-y-2 max-h-[120px] overflow-y-auto pr-1">
                    {workflowToConfig.globalVariables.map((v, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={v.key}
                          onChange={(e) => {
                            const newVars = [...workflowToConfig.globalVariables];
                            newVars[idx].key = e.target.value;
                            setWorkflowToConfig({ ...workflowToConfig, globalVariables: newVars });
                          }}
                          placeholder="键名 (e.g. dt)"
                          className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs outline-none focus:border-primary font-bold text-slate-700"
                        />
                        <span className="text-xs text-slate-400">=</span>
                        <input
                          type="text"
                          value={v.value}
                          onChange={(e) => {
                            const newVars = [...workflowToConfig.globalVariables];
                            newVars[idx].value = e.target.value;
                            setWorkflowToConfig({ ...workflowToConfig, globalVariables: newVars });
                          }}
                          placeholder="键值 (e.g. ${yyyy-MM-dd})"
                          className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs outline-none focus:border-primary text-slate-700"
                        />
                        <button
                          onClick={() => {
                            const newVars = workflowToConfig.globalVariables.filter((_, i) => i !== idx);
                            setWorkflowToConfig({ ...workflowToConfig, globalVariables: newVars });
                          }}
                          className="h-8 w-8 text-slate-400 hover:text-rose-500 flex items-center justify-center shrink-0"
                          title="删除参数"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-500">工作流描述</span>
                <textarea
                  value={workflowToConfig.description}
                  onChange={(e) => setWorkflowToConfig({ ...workflowToConfig, description: e.target.value })}
                  rows={2}
                  className="w-full rounded-lg border border-slate-200 bg-white p-3 text-xs outline-none transition duration-200 focus:border-primary resize-none text-slate-600 leading-normal"
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
              <Button 
                onClick={() => {
                  setScheduleModalOpen(false);
                  setWorkflowToConfig(null);
                }}
                className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all active:scale-95"
              >
                取消
              </Button>
              <Button 
                onClick={handleSaveScheduleConfig}
                className="h-8 rounded-lg bg-primary text-white border-transparent hover:bg-primary/95 shadow-sm px-4 text-xs font-bold transition-all active:scale-95"
              >
                保存配置策略
              </Button>
            </div>
          </div>
        </div>
      )}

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
