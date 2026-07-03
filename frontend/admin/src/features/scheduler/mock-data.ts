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

export const initialDesignerNodes: WorkflowNode[] = [
  { id: '1', flinkJobId: 3, jobName: 'ods-user-log-sync', type: 'SQL', status: 'SUCCESS', duration: '2m 14s', x: 40, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' },
  { id: '2', flinkJobId: 4, jobName: 'dwd-click-event-cleanup', type: 'JAR', status: 'RUNNING', duration: '处理中...', x: 300, y: 70, maxRetries: 0, retryInterval: 60, timeoutMinutes: 30, onTimeout: 'KILL_AND_ALARM' },
  { id: '3', flinkJobId: 2, jobName: 'flink-sql-select-preview-demo', type: 'SQL', status: 'PENDING', duration: '挂起中', x: 560, y: 150, maxRetries: 2, retryInterval: 120, timeoutMinutes: 0, onTimeout: 'ALARM_ONLY' },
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
        { id: '1', flinkJobId: 3, jobName: 'ods-user-log-sync', type: 'SQL', status: 'IDLE', x: 40, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' },
      ],
      edges: [],
      remark: '初始提交，引入 ODS 日志单节点采集。',
    },
    {
      version: 'V2',
      time: '2026-06-30 09:12:44',
      nodes: [
        { id: '1', flinkJobId: 3, jobName: 'ods-user-log-sync', type: 'SQL', status: 'SUCCESS', x: 40, y: 150, maxRetries: 3, retryInterval: 30, timeoutMinutes: 15, onTimeout: 'ALARM_ONLY' },
        { id: '2', flinkJobId: 4, jobName: 'dwd-click-event-cleanup', type: 'JAR', status: 'IDLE', x: 300, y: 70, maxRetries: 0, retryInterval: 60, timeoutMinutes: 30, onTimeout: 'KILL_AND_ALARM' },
      ],
      edges: [{ from: '1', to: '2', strategy: 'WAIT_SUCCESS' }],
      remark: '加入 ODS -> DWD 依赖线，形成双级联编排模式。',
    },
  ],
};
