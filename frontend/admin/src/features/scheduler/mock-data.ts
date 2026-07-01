import type { VersionSnapshot, Workflow, WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';

export const initialSelectedWorkflow: Workflow = {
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
  variables: [
    { key: 'dt', value: '${yyyy-MM-dd - 1d}' },
    { key: 'limit_count', value: '100' },
  ],
  alertChannelId: 1,
};

export const initialWorkflows: Workflow[] = [
  initialSelectedWorkflow,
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
    variables: [{ key: 'interval_min', value: '5' }],
    alertChannelId: undefined,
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
    variables: [{ key: 'audit_month', value: '${yyyy-MM - 1m}' }],
    alertChannelId: undefined,
  },
];

export const atomicJobs: Array<{ name: string; type: 'SQL' | 'JAR'; desc: string }> = [
  { name: 'ods-user-log-sync', type: 'SQL', desc: '用户访问原始日志同步' },
  { name: 'dwd-click-event-cleanup', type: 'JAR', desc: '点击流事件深度清洗清洗' },
  { name: 'flink-sql-select-preview-demo', type: 'SQL', desc: '指标预览与调试开发作业' },
  { name: 'ods-payment-stream', type: 'SQL', desc: '支付流水同步作业' },
  { name: 'dwd-payment-enrichment', type: 'JAR', desc: '支付明细宽表拼接' },
];

export const initialDesignerNodes: WorkflowNode[] = [
  { id: '1', jobName: 'ods-user-log-sync', type: 'SQL', status: 'SUCCESS', duration: '2m 14s', x: 40, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' },
  { id: '2', jobName: 'dwd-click-event-cleanup', type: 'JAR', status: 'RUNNING', duration: '处理中...', x: 300, y: 70, maxRetries: 0, retryInterval: 60, timeoutMinutes: 30, onTimeout: 'KILL_AND_ALARM' },
  { id: '3', jobName: 'flink-sql-select-preview-demo', type: 'SQL', status: 'PENDING', duration: '挂起中', x: 560, y: 150, maxRetries: 2, retryInterval: 120, timeoutMinutes: 0, onTimeout: 'ALARM_ONLY' },
];

export const initialDesignerEdges: WorkflowEdge[] = [
  { from: '1', to: '2', strategy: 'WAIT_SUCCESS' },
  { from: '2', to: '3', strategy: 'WAIT_SUCCESS' },
];

export const initialWorkflowVersions: Record<number, VersionSnapshot[]> = {
  1: [
    {
      version: 'V1',
      time: '2026-06-29 14:22:05',
      nodes: [
        { id: '1', jobName: 'ods-user-log-sync', type: 'SQL', status: 'IDLE', x: 40, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' },
      ],
      edges: [],
      remark: '初始提交，引入 ODS 日志单节点采集。',
    },
    {
      version: 'V2',
      time: '2026-06-30 09:12:44',
      nodes: [
        { id: '1', jobName: 'ods-user-log-sync', type: 'SQL', status: 'SUCCESS', x: 40, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' },
        { id: '2', jobName: 'dwd-click-event-cleanup', type: 'JAR', status: 'IDLE', x: 300, y: 70, maxRetries: 0, retryInterval: 60, timeoutMinutes: 30, onTimeout: 'KILL_AND_ALARM' },
      ],
      edges: [{ from: '1', to: '2', strategy: 'WAIT_SUCCESS' }],
      remark: '加入 ODS -> DWD 依赖线，形成双级联编排模式。',
    },
  ],
};
