'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  listSchedulerExecutionLogs,
  listSchedulerExecutions,
  listSchedulerNodeExecutions,
} from '@/shared/api';
import type {
  SchedulerExecutionLogResponse,
  SchedulerExecutionResponse,
  SchedulerNodeExecutionResponse,
} from '@/shared/api';
import type { Workflow } from '@/features/scheduler/types';
import { getErrorMessage } from '@/lib/error-message';

interface UseSchedulerExecutionLogsStateOptions {
  setSelectedWorkflow: (workflow: Workflow | null) => void;
}

export function useSchedulerExecutionLogsState({
  setSelectedWorkflow,
}: UseSchedulerExecutionLogsStateOptions) {
  const [executionLogsOpen, setExecutionLogsOpen] = useState(false);
  const [executionLogsWorkflow, setExecutionLogsWorkflow] = useState<Workflow | null>(null);
  const [executionRows, setExecutionRows] = useState<SchedulerExecutionResponse[]>([]);
  const [selectedExecutionId, setSelectedExecutionId] = useState<number | null>(null);
  const [executionLogRows, setExecutionLogRows] = useState<SchedulerExecutionLogResponse[]>([]);
  const [executionNodeRows, setExecutionNodeRows] = useState<SchedulerNodeExecutionResponse[]>([]);
  const [executionLogsLoading, setExecutionLogsLoading] = useState(false);
  const [executionDetailsLoading, setExecutionDetailsLoading] = useState(false);
  const [executionDetailsError, setExecutionDetailsError] = useState<string | undefined>();
  const selectedExecutionIdRef = useRef<number | null>(null);
  const executionLogsOpenRef = useRef(false);

  const setSelectedLogExecutionId = useCallback((executionId: number | null) => {
    selectedExecutionIdRef.current = executionId;
    setSelectedExecutionId(executionId);
  }, []);

  const setExecutionLogsModalOpen = useCallback((open: boolean) => {
    executionLogsOpenRef.current = open;
    setExecutionLogsOpen(open);
  }, []);

  const loadExecutionDetails = useCallback(async (executionId: number, silent = false) => {
    setSelectedLogExecutionId(executionId);
    if (!silent) setExecutionDetailsLoading(true);
    setExecutionDetailsError(undefined);
    try {
      const [nodeRows, logRows] = await Promise.all([
        listSchedulerNodeExecutions(executionId),
        listSchedulerExecutionLogs(executionId),
      ]);
      if (selectedExecutionIdRef.current !== executionId) return;
      setExecutionNodeRows(nodeRows);
      setExecutionLogRows(logRows);
    } catch (error) {
      if (selectedExecutionIdRef.current !== executionId) return;
      if (!silent) {
        setExecutionNodeRows([]);
        setExecutionLogRows([]);
      }
      setExecutionDetailsError(getErrorMessage(error, '加载本次执行日志失败'));
    } finally {
      if (selectedExecutionIdRef.current === executionId && !silent) {
        setExecutionDetailsLoading(false);
      }
    }
  }, [setSelectedLogExecutionId]);

  const loadWorkflowExecutionLogs = useCallback(async (workflow: Workflow, preferredExecutionId?: number, silent = false) => {
    setExecutionLogsWorkflow(workflow);
    setSelectedWorkflow(workflow);
    setExecutionLogsModalOpen(true);
    if (!silent) setExecutionLogsLoading(true);
    setExecutionDetailsError(undefined);
    if (!silent) {
      setExecutionRows([]);
      setExecutionNodeRows([]);
      setExecutionLogRows([]);
    }
    try {
      const executions = await listSchedulerExecutions({
        isPager: 1,
        page: 1,
        size: 20,
        workflowId: workflow.id,
      });
      const rows = executions.list ?? [];
      setExecutionRows(rows);
      const targetExecutionId = preferredExecutionId ?? selectedExecutionIdRef.current ?? rows[0]?.id ?? null;
      if (targetExecutionId) {
        await loadExecutionDetails(targetExecutionId, silent);
      } else {
        setSelectedLogExecutionId(null);
      }
    } catch (error) {
      if (!silent) {
        setExecutionRows([]);
        setSelectedLogExecutionId(null);
      }
      setExecutionDetailsError(getErrorMessage(error, '加载执行记录失败'));
    } finally {
      if (!silent) setExecutionLogsLoading(false);
    }
  }, [loadExecutionDetails, setExecutionLogsModalOpen, setSelectedLogExecutionId, setSelectedWorkflow]);

  const openWorkflowExecutionLogs = useCallback(async (workflow: Workflow, preferredExecutionId?: number) => {
    await loadWorkflowExecutionLogs(workflow, preferredExecutionId, false);
  }, [loadWorkflowExecutionLogs]);

  const closeExecutionLogs = useCallback(() => {
    setExecutionLogsModalOpen(false);
    setExecutionLogsWorkflow(null);
    setExecutionRows([]);
    setSelectedLogExecutionId(null);
    setExecutionNodeRows([]);
    setExecutionLogRows([]);
    setExecutionDetailsError(undefined);
  }, [setExecutionLogsModalOpen, setSelectedLogExecutionId]);

  const isViewingExecution = useCallback((executionId: number) => {
    return executionLogsOpenRef.current && selectedExecutionIdRef.current === executionId;
  }, []);

  const updateSelectedExecutionDetails = useCallback((
    nodeRows: SchedulerNodeExecutionResponse[],
    logRows: SchedulerExecutionLogResponse[],
  ) => {
    setExecutionNodeRows(nodeRows);
    setExecutionLogRows(logRows);
    setExecutionDetailsLoading(false);
    setExecutionDetailsError(undefined);
  }, []);

  useEffect(() => {
    if (!executionLogsOpen || !executionLogsWorkflow) return;
    const timer = window.setInterval(() => {
      void loadWorkflowExecutionLogs(executionLogsWorkflow, selectedExecutionIdRef.current ?? undefined, true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [executionLogsOpen, executionLogsWorkflow, loadWorkflowExecutionLogs]);

  return {
    closeExecutionLogs,
    executionDetailsError,
    executionDetailsLoading,
    executionLogRows,
    executionLogsLoading,
    executionLogsOpen,
    executionLogsWorkflow,
    executionNodeRows,
    executionRows,
    isViewingExecution,
    loadExecutionDetails,
    openWorkflowExecutionLogs,
    selectedExecutionId,
    updateSelectedExecutionDetails,
  };
}
