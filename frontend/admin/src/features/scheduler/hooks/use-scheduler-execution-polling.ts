'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  getListSchedulerWorkflowsQueryKey,
  listSchedulerExecutionLogs,
  listSchedulerExecutions,
  listSchedulerNodeExecutions,
} from '@/shared/api';
import type { SchedulerExecutionLogResponse, SchedulerNodeExecutionResponse } from '@/shared/api';
import { formatExecutionLogs, formatSchedulerTime, delay } from '@/features/scheduler/lib/runtime';
import { isTerminalExecutionStatus } from '@/features/scheduler/status';
import type { Workflow, WorkflowNode } from '@/features/scheduler/types';
import { formatBackendUtcDuration } from '@/lib/date';
import { getErrorMessage } from '@/lib/error-message';

interface UseSchedulerExecutionPollingOptions {
  isViewingExecution: (executionId: number) => boolean;
  setDesignerNodes: React.Dispatch<React.SetStateAction<WorkflowNode[]>>;
  setIsRunning: (running: boolean) => void;
  setRunLogs: React.Dispatch<React.SetStateAction<string[]>>;
  setRunningExecutionId: (executionId: number | null) => void;
  setRunningWorkflowId: (workflowId: number | null) => void;
  showToast: (message: string) => void;
  updateSelectedExecutionDetails: (
    nodeRows: SchedulerNodeExecutionResponse[],
    logRows: SchedulerExecutionLogResponse[],
  ) => void;
}

export function useSchedulerExecutionPolling({
  isViewingExecution,
  setDesignerNodes,
  setIsRunning,
  setRunLogs,
  setRunningExecutionId,
  setRunningWorkflowId,
  showToast,
  updateSelectedExecutionDetails,
}: UseSchedulerExecutionPollingOptions) {
  const queryClient = useQueryClient();
  const pollTokenRef = useRef(0);

  const cancelExecutionPolling = useCallback(() => {
    pollTokenRef.current += 1;
  }, []);

  useEffect(() => cancelExecutionPolling, [cancelExecutionPolling]);

  const pollWorkflowExecution = useCallback(async (workflow: Workflow, executionId: number, pollToken: number) => {
    const isCurrentPoll = () => pollTokenRef.current === pollToken;
    setRunningWorkflowId(workflow.id);
    setRunningExecutionId(executionId);
    try {
      for (let index = 0; index < 600; index += 1) {
        if (!isCurrentPoll()) return;
        const executions = await listSchedulerExecutions({
          isPager: 1,
          page: 1,
          size: 10,
          workflowId: workflow.id,
        });
        const executionRows = executions.list ?? [];
        const currentExecution = executionRows.find((item) => item.id === executionId) ?? executionRows[0];
        const [nodeRows, logRows] = await Promise.all([
          listSchedulerNodeExecutions(executionId),
          listSchedulerExecutionLogs(executionId),
        ]);
        if (!isCurrentPoll()) return;
        setRunLogs(formatExecutionLogs(workflow, logRows));
        if (isViewingExecution(executionId)) {
          updateSelectedExecutionDetails(nodeRows, logRows);
        }
        setDesignerNodes((prev) =>
          prev.map((node) => {
            const nodeExecution = nodeRows.find((item) => item.nodeKey === node.id);
            if (!nodeExecution) return node;
            return {
              ...node,
              status: (nodeExecution.status ?? 'PENDING') as WorkflowNode['status'],
              flinkRuntimeJobId: nodeExecution.flinkRuntimeJobId ?? node.flinkRuntimeJobId,
              duration: formatBackendUtcDuration(nodeExecution.startedAt, nodeExecution.finishedAt),
            };
          }),
        );

        if (isTerminalExecutionStatus(currentExecution?.status)) {
          setIsRunning(false);
          if (currentExecution?.status === 'SUCCESS') {
            showToast('工作流运行完成');
          } else if (currentExecution?.status === 'CANCELED') {
            showToast('工作流运行已取消');
          } else {
            showToast(currentExecution?.message ?? '工作流运行失败，请查看运行日志');
          }
          return;
        }
        await delay(2000);
      }
      if (!isCurrentPoll()) return;
      setRunLogs((prev) => [...prev, `[${formatSchedulerTime()}] [WARNING] 运行状态轮询超时，请稍后手动刷新运行日志。`]);
    } catch (error) {
      if (!isCurrentPoll()) return;
      setRunLogs((prev) => [...prev, `[${formatSchedulerTime()}] [ERROR] ${getErrorMessage(error, '刷新运行状态失败')}`]);
    } finally {
      if (!isCurrentPoll()) return;
      setRunningWorkflowId(null);
      setRunningExecutionId(null);
      setIsRunning(false);
      await queryClient.invalidateQueries({ queryKey: getListSchedulerWorkflowsQueryKey() });
    }
  }, [
    isViewingExecution,
    queryClient,
    setDesignerNodes,
    setIsRunning,
    setRunLogs,
    setRunningExecutionId,
    setRunningWorkflowId,
    showToast,
    updateSelectedExecutionDetails,
  ]);

  const startWorkflowPolling = useCallback((workflow: Workflow, executionId: number) => {
    pollTokenRef.current += 1;
    return pollWorkflowExecution(workflow, executionId, pollTokenRef.current);
  }, [pollWorkflowExecution]);

  return {
    cancelExecutionPolling,
    startWorkflowPolling,
  };
}
