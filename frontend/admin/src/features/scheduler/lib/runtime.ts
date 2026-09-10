import type { SchedulerExecutionLogResponse } from '@/shared/api';
import type { Workflow, WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';
import { toDefinitionRequest } from '@/features/scheduler/api-adapters';
import { formatBackendUtcDateTime } from '@/lib/date';

export function formatSchedulerTime() {
  return new Date().toTimeString().split(' ')[0];
}

export function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function draftFingerprint(workflow: Workflow, nodes: WorkflowNode[], edges: WorkflowEdge[]) {
  const definition = toDefinitionRequest(workflow, nodes, edges);
  return JSON.stringify({
    ...definition,
    workflow: {
      workflowName: workflow.name,
      description: workflow.description,
      cron: workflow.cron,
      period: workflow.period,
      timezone: workflow.timezone,
      status: workflow.status,
      executionMode: workflow.executionMode,
      failureStrategy: workflow.failureStrategy,
      concurrentPolicy: workflow.concurrentPolicy,
      alertChannelId: workflow.alertChannelId ?? null,
      alertRule: workflow.alertRule,
    },
  });
}

export function workflowConfigFingerprint(workflow: Pick<Workflow, 'name' | 'description' | 'cron' | 'period' | 'timezone' | 'status' | 'executionMode' | 'failureStrategy' | 'concurrentPolicy' | 'alertChannelId' | 'alertRule'>) {
  return JSON.stringify({
    workflowName: workflow.name,
    description: workflow.description,
    cron: workflow.cron,
    period: workflow.period,
    timezone: workflow.timezone,
    status: workflow.status,
    executionMode: workflow.executionMode,
    failureStrategy: workflow.failureStrategy,
    concurrentPolicy: workflow.concurrentPolicy,
    alertChannelId: workflow.alertChannelId ?? null,
    alertRule: workflow.alertRule,
  });
}

export function formatExecutionLogs(workflow: Workflow, logs: SchedulerExecutionLogResponse[]) {
  if (logs.length === 0) {
    return [
      `[${formatSchedulerTime()}] [SYSTEM] 工作流「${workflow.name}」暂无后端运行记录。`,
      `[${formatSchedulerTime()}] [SCHEDULER] Cron：${workflow.cron || '-'} | 启用状态：${workflow.status}`,
    ];
  }

  return logs.map((log) => {
    const node = log.nodeKey ? ` [${log.nodeKey}]` : '';
    const event = log.eventType ? ` ${log.eventType}` : '';
    return `[${formatBackendUtcDateTime(log.createdAt)}] [${log.level ?? 'INFO'}]${node}${event} | ${log.message ?? '-'}`;
  });
}
