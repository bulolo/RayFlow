export interface Workflow {
  id: number;
  name: string;
  description: string;
  tags: string;
  cron: string;
  period: string;
  timezone?: string;
  status: 'ACTIVE' | 'PAUSED';
  latestExecutionStatus: 'SUCCESS' | 'RUNNING' | 'FAILED' | 'PENDING' | 'RETRYING' | 'CANCELED' | 'UNKNOWN';
  latestVersion?: string;
  nodeCount: number;
  lastRunTime: string;
  nextRunTime: string;
  createdAt: string;
  updatedAt: string;
  creatorName?: string;
  executionMode: 'TOPOLOGY' | 'SERIAL_QUEUE';
  failureStrategy: 'BLOCK_ALL' | 'CONTINUE_NEXT';
  concurrentPolicy: 'SERIAL_RUNS' | 'CONCURRENT';
  variables: Array<{ key: string; value: string }>;
  alertChannelId?: number;
  alertRule: string;
}

export const WORKFLOW_ALERT_EVENTS = [
  { key: 'FAILED', label: '运行失败' },
  { key: 'CANCELED', label: '运行取消' },
  { key: 'TRIGGER_FAILED', label: '触发失败' },
  { key: 'SUCCESS', label: '运行成功' },
] as const;

export const DEFAULT_WORKFLOW_ALERT_RULE = 'FAILED,CANCELED,TRIGGER_FAILED';

export type WorkflowStatusFilter = 'all' | Workflow['status'];
export type WorkflowExecutionFilter = 'all' | Workflow['latestExecutionStatus'];
export type WorkflowAlertFilter = 'all' | 'bound' | 'unbound' | `channel:${number}`;
export type WorkflowSortField = 'name' | 'schedule' | 'lastRunTime';
export type WorkflowSortOrder = 'asc' | 'desc';

export interface WorkflowNode {
  id: string;
  recordId?: number;
  nodeType: 'FLINK' | 'SHELL' | 'STARROCKS_SQL';
  jobId?: number;
  /** Runtime Flink job id assigned for the current workflow execution. */
  flinkRuntimeJobId?: string;
  /** Name of the Flink runtime bound to the job. */
  jobRuntimeName?: string;
  starrocksConnectionName?: string;
  serverConnectionId?: number;
  serverConnectionName?: string;
  shellScript?: string;
  shellWorkingDirectory?: string;
  jobRuntimeMode?: string;
  jobPublishStatus?: 'PUBLISHED' | 'UNPUBLISHED' | 'OUTDATED' | 'BUILDING' | 'FAILED' | string;
  jobLatestVersion?: string;
  jobLatestVersionImagePublishStatus?: string;
  jobName: string;
  jobDescription?: string;
  type: 'SQL' | 'JAR' | 'SHELL' | 'STARROCKS_SQL';
  status: 'SUCCESS' | 'RUNNING' | 'PENDING' | 'RETRYING' | 'FAILED' | 'SKIPPED' | 'CANCELED' | 'IDLE';
  duration?: string;
  x: number;
  y: number;
  maxRetries: number;
  retryInterval: number;
  startDelaySeconds: number;
  downstreamDelaySeconds: number;
  timeoutMinutes: number;
  onTimeout: 'ALARM_ONLY' | 'KILL_AND_ALARM';
  executionEnabled: boolean;
}

export interface WorkflowEdge {
  from: string;
  to: string;
  strategy: 'WAIT_SUCCESS' | 'WAIT_ENDED' | 'WAIT_FAILED';
}

export interface VersionSnapshot {
  id: number;
  version: string;
  time: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  variables: Array<{ key: string; value: string }>;
  workflowConfig?: Pick<Workflow, 'name' | 'description' | 'cron' | 'period' | 'timezone' | 'status' | 'executionMode' | 'failureStrategy' | 'concurrentPolicy' | 'alertChannelId' | 'alertRule'>;
  remark: string;
  currentRunning?: boolean;
  creatorName?: string;
}
