import type {
  FlinkJobResponse,
  FlinkJobSummaryResponse,
  SchedulerDefinitionRequest,
  SchedulerDefinitionResponse,
  SchedulerEdgeResponse,
  SchedulerNodeResponse,
  SchedulerVersionResponse,
  SchedulerWorkflowRequest,
  SchedulerWorkflowResponse,
} from '@/shared/api';
import { DEFAULT_WORKFLOW_ALERT_RULE } from '@/features/scheduler/types';
import type { VersionSnapshot, Workflow, WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';
import { formatBackendUtcDateTime } from '@/lib/date';

export type AtomicSchedulerJob = {
  id: number;
  name: string;
  type: 'SQL' | 'JAR';
  publishStatus: string;
  latestVersion: string;
  latestVersionImagePublishStatus: string;
  desc: string;
  flinkJobId: string;
  group: string;
  tags: string;
};

export function toWorkflow(response: SchedulerWorkflowResponse): Workflow {
  const latestExecutionStatus = normalizeExecutionStatus(response.latestExecutionStatus);
  return {
    id: response.id ?? 0,
    name: response.workflowName ?? '',
    description: response.description ?? '',
    cron: response.cron ?? '',
    period: response.period ?? '',
    timezone: response.timezone,
    status: response.status === 'ACTIVE' ? 'ACTIVE' : 'PAUSED',
    latestExecutionStatus,
    latestVersion: response.latestVersion,
    nodeCount: response.nodeCount ?? 0,
    lastRunTime: formatBackendUtcDateTime(response.lastRunTime),
    nextRunTime: formatBackendUtcDateTime(response.nextRunTime),
    createdAt: formatBackendUtcDateTime(response.createdAt),
    updatedAt: formatBackendUtcDateTime(response.updatedAt),
    creatorName: response.creatorName,
    executionMode: response.executionMode === 'SERIAL_QUEUE' ? 'SERIAL_QUEUE' : 'TOPOLOGY',
    failureStrategy: response.failureStrategy === 'CONTINUE_NEXT' ? 'CONTINUE_NEXT' : 'BLOCK_ALL',
    concurrentPolicy: response.concurrentPolicy === 'CONCURRENT' ? 'CONCURRENT' : 'SERIAL_RUNS',
    variables: [],
    alertChannelId: response.alertChannelId,
    alertRule: response.alertRule ?? DEFAULT_WORKFLOW_ALERT_RULE,
  };
}

function normalizeExecutionStatus(status?: string): Workflow['latestExecutionStatus'] {
  if (
    status === 'SUCCESS'
    || status === 'RUNNING'
    || status === 'FAILED'
    || status === 'PENDING'
    || status === 'RETRYING'
    || status === 'CANCELED'
  ) {
    return status;
  }
  return 'UNKNOWN';
}

export function toWorkflowRequest(workflow: Workflow): SchedulerWorkflowRequest {
  const request: SchedulerWorkflowRequest = {
    workflowName: workflow.name,
    description: workflow.description,
    cron: workflow.cron,
    period: workflow.period,
    timezone: workflow.timezone,
    status: workflow.status,
    executionMode: workflow.executionMode,
    failureStrategy: workflow.failureStrategy,
    concurrentPolicy: workflow.concurrentPolicy,
    alertChannelId: workflow.alertChannelId,
    alertRule: workflow.alertRule,
  };
  return request;
}

export function toWorkflowFromDefinition(definition: SchedulerDefinitionResponse): Workflow | null {
  if (!definition.workflow) return null;
  return {
    ...toWorkflow(definition.workflow),
    variables: (definition.variables ?? []).map((variable) => ({
      key: variable.variableKey ?? '',
      value: variable.variableValue ?? '',
    })),
  };
}

export function toAtomicJob(job: FlinkJobResponse | FlinkJobSummaryResponse): AtomicSchedulerJob | null {
  if (!job.id || !job.jobName) return null;
  return {
    id: job.id,
    name: job.jobName,
    type: job.jobType === 'JAR' ? 'JAR' : 'SQL',
    publishStatus: job.publishStatus ?? '',
    latestVersion: job.latestVersionName ?? '',
    latestVersionImagePublishStatus: job.latestVersionImagePublishStatus ?? '',
    desc: job.description ?? '',
    flinkJobId: job.flinkJobId ?? '',
    group: job.jobGroup ?? '',
    tags: job.jobTags ?? '',
  };
}

export function toNode(response: SchedulerNodeResponse): WorkflowNode {
  return {
    id: response.nodeKey ?? String(response.id ?? Date.now()),
    recordId: response.id,
    flinkJobId: response.flinkJobId ?? 0,
    flinkJobPublishStatus: response.flinkJobPublishStatus,
    flinkJobLatestVersion: response.flinkJobLatestVersion,
    flinkJobLatestVersionImagePublishStatus: response.flinkJobLatestVersionImagePublishStatus,
    jobName: response.jobName ?? '',
    type: response.jobType === 'JAR' ? 'JAR' : 'SQL',
    status: 'IDLE',
    duration: '-',
    x: response.positionX ?? 40,
    y: response.positionY ?? 80,
    maxRetries: response.maxRetries ?? 0,
    retryInterval: response.retryInterval ?? 60,
    timeoutMinutes: response.timeoutMinutes ?? 0,
    onTimeout: response.onTimeout === 'KILL_AND_ALARM' ? 'KILL_AND_ALARM' : 'ALARM_ONLY',
    executionEnabled: response.executionEnabled ?? true,
  };
}

export function toEdge(response: SchedulerEdgeResponse): WorkflowEdge {
  return {
    from: response.fromNodeKey ?? '',
    to: response.toNodeKey ?? '',
    strategy: response.strategy === 'WAIT_FAILED' ? 'WAIT_FAILED' : response.strategy === 'WAIT_ENDED' ? 'WAIT_ENDED' : 'WAIT_SUCCESS',
  };
}

export function toDefinitionRequest(workflow: Workflow, nodes: WorkflowNode[], edges: WorkflowEdge[]): SchedulerDefinitionRequest {
  return {
    nodes: nodes.map((node) => ({
      nodeKey: node.id,
      flinkJobId: node.flinkJobId,
      maxRetries: node.maxRetries,
      retryInterval: node.retryInterval,
      timeoutMinutes: node.timeoutMinutes,
      onTimeout: node.onTimeout,
      executionEnabled: node.executionEnabled,
      positionX: Math.round(node.x),
      positionY: Math.round(node.y),
    })),
    edges: edges.map((edge) => ({
      fromNodeKey: edge.from,
      toNodeKey: edge.to,
      strategy: edge.strategy,
    })),
    variables: workflow.variables.map((variable) => ({
      variableKey: variable.key,
      variableValue: variable.value,
    })),
  };
}

export function toVersionSnapshot(version: SchedulerVersionResponse): VersionSnapshot {
  const snapshot = parseVersionSnapshot(version.snapshotJson);
  return {
    id: version.id ?? 0,
    version: version.versionName ?? `V${version.versionNo ?? '-'}`,
    time: formatBackendUtcDateTime(version.createdAt),
    nodes: snapshot.nodes,
    edges: snapshot.edges,
    variables: snapshot.variables,
    remark: version.remark ?? '',
    currentRunning: version.currentRunning ?? false,
    creatorName: version.creatorName,
  };
}

function parseVersionSnapshot(snapshotJson?: string): Pick<VersionSnapshot, 'nodes' | 'edges' | 'variables'> {
  if (!snapshotJson) {
    return { nodes: [], edges: [], variables: [] };
  }
  try {
    const snapshot = JSON.parse(snapshotJson) as SchedulerDefinitionResponse;
    return {
      nodes: (snapshot.nodes ?? []).map(toNode),
      edges: (snapshot.edges ?? []).map(toEdge),
      variables: (snapshot.variables ?? []).map((variable) => ({
        key: variable.variableKey ?? '',
        value: variable.variableValue ?? '',
      })),
    };
  } catch {
    return { nodes: [], edges: [], variables: [] };
  }
}
