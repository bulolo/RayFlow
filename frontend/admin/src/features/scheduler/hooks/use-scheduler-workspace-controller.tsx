'use client';

import {
  toAtomicJob,
  toDefinitionRequest,
  toEdge,
  toNode,
  toWorkflowFromDefinition,
} from '@/features/scheduler/api-adapters';
import { useSchedulerDesignerState } from '@/features/scheduler/hooks/use-scheduler-designer-state';
import { useSchedulerExecutionLogsState } from '@/features/scheduler/hooks/use-scheduler-execution-logs-state';
import { useSchedulerExecutionPolling } from '@/features/scheduler/hooks/use-scheduler-execution-polling';
import { useSchedulerVersionState } from '@/features/scheduler/hooks/use-scheduler-version-state';
import { useSchedulerWorkflowState } from '@/features/scheduler/hooks/use-scheduler-workflow-state';
import {
  draftFingerprint,
  formatExecutionLogs,
  formatSchedulerTime,
  workflowConfigFingerprint,
} from '@/features/scheduler/lib/runtime';
import {
  buildSchedulerWorkspaceUrl,
  SCHEDULER_MODE_PARAM,
  SCHEDULER_WORKFLOW_ID_PARAM,
} from '@/features/scheduler/lib/workspace-navigation';
import type { VersionSnapshot, Workflow, WorkflowNode } from '@/features/scheduler/types';
import { formatBackendUtcDuration } from '@/lib/date';
import { getErrorMessage } from '@/lib/error-message';
import type { SchedulerRunRequest } from '@/shared/api';
import {
  getListSchedulerWorkflowsQueryKey,
  getSchedulerWorkflowDefinition,
  listJobSummaries,
  listSchedulerExecutionLogs,
  listSchedulerExecutions,
  listSchedulerNodeExecutions,
  useCancelSchedulerExecution,
  listFlinkRuntimes,
  listServerConnections,
  listStarRocksConnections,
  useListJobs,
  useListNotificationChannels,
  useRunSchedulerWorkflow,
  useUpdateSchedulerWorkflowDefinition,
} from '@/shared/api';
import { collectAllPages } from '@/shared/api/pagination';
import { getStoredTenantSlug } from '@/shared/tenant/storage';
import { useUIStore } from '@/stores/ui-store';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/lib/toast';
const RUN_MODE_DRAFT: SchedulerRunRequest['mode'] = 'DRAFT';
const RUN_MODE_PUBLISHED: SchedulerRunRequest['mode'] = 'PUBLISHED';
type PendingDesignerNavigation = { mode: 'workflows' } | { mode: 'designer'; workflowId: number };
export function useSchedulerWorkspaceController() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const setPlatformOpen = useUIStore((state) => state.setPlatformOpen);
  const channelsQuery = useListNotificationChannels();
  const channelsList = channelsQuery.data?.list ?? [];
  const tenantSlug = getStoredTenantSlug();
  const [jobKeyword, setJobKeyword] = useState('');
  const [nodeJobKeyword, setNodeJobKeyword] = useState('');
  const [debouncedNodeJobKeyword, setDebouncedNodeJobKeyword] = useState('');
  const flinkJobsQuery = useQuery({
    queryKey: ['scheduler-job-summaries', tenantSlug],
    queryFn: () =>
      collectAllPages(
        (page, size) => listJobSummaries({ page, size }),
        (job) => job.id,
      ),
  });
  const flinkRuntimesQuery = useQuery({
    queryKey: ['scheduler-flink-runtimes', tenantSlug],
    queryFn: () =>
      collectAllPages(
        (page, size) => listFlinkRuntimes({ page, size }),
        (runtime) => runtime.id,
      ),
  });
  const serverConnectionsQuery = useQuery({
    queryKey: ['scheduler-server-connections', tenantSlug],
    queryFn: () => listServerConnections(),
  });
  const starRocksConnectionsQuery = useQuery({
    queryKey: ['scheduler-starrocks-connections', tenantSlug],
    queryFn: () => listStarRocksConnections(),
  });
  const runtimeNameById = useMemo(
    () => new Map((flinkRuntimesQuery.data ?? []).map((runtime) => [runtime.id, runtime.clusterName ?? ''])),
    [flinkRuntimesQuery.data],
  );
  const serverConnectionNameById = useMemo(
    () => new Map((serverConnectionsQuery.data?.list ?? []).map((connection) => [connection.id, connection.connectionName ?? ''])),
    [serverConnectionsQuery.data],
  );
  const starRocksConnectionNameById = useMemo(
    () => new Map((starRocksConnectionsQuery.data?.list ?? []).map((connection) => [connection.id, connection.connectionName ?? ''])),
    [starRocksConnectionsQuery.data],
  );
  const atomicJobs = useMemo(
    () =>
      (flinkJobsQuery.data ?? [])
        .map(toAtomicJob)
        .filter((job): job is NonNullable<typeof job> => Boolean(job))
        .map((job) => ({
          ...job,
          runtimeName: job.clusterId ? runtimeNameById.get(job.clusterId) : undefined,
          serverConnectionName: job.serverConnectionId ? serverConnectionNameById.get(job.serverConnectionId) : undefined,
          starrocksConnectionName: job.starrocksConnectionId ? starRocksConnectionNameById.get(job.starrocksConnectionId) : undefined,
        })),
    [flinkJobsQuery.data, runtimeNameById, serverConnectionNameById, starRocksConnectionNameById],
  );
  const atomicJobById = useMemo(() => new Map(atomicJobs.map((job) => [job.id, job])), [atomicJobs]);
  const updateDefinitionMutation = useUpdateSchedulerWorkflowDefinition();
  const runWorkflowMutation = useRunSchedulerWorkflow();
  const cancelExecutionMutation = useCancelSchedulerExecution();

  const [viewMode, setViewMode] = useState<'workflows' | 'designer'>('workflows');
  const [selectedWorkflow, setSelectedWorkflow] = useState<Workflow | null>(null);
  const [pendingDesignerNavigation, setPendingDesignerNavigation] =
    useState<PendingDesignerNavigation | null>(null);
  const [pendingRollbackSnapshot, setPendingRollbackSnapshot] = useState<VersionSnapshot | null>(null);
  const [runningWorkflowId, setRunningWorkflowId] = useState<number | null>(null);
  const [runningExecutionId, setRunningExecutionId] = useState<number | null>(null);
  const [runMenuOpen, setRunMenuOpen] = useState(false);
  const [savedDraftFingerprint, setSavedDraftFingerprint] = useState<string | null>(null);
  const [draftChangedSincePublish, setDraftChangedSincePublish] = useState(false);
  const loadingDesignerWorkflowIdRef = useRef<number | null>(null);
  const loadedDesignerWorkflowIdRef = useRef<number | null>(null);
  const runMenuTriggerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedNodeJobKeyword(nodeJobKeyword);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [nodeJobKeyword]);

  const showToast = useCallback((message: string) => toast(message), []);

  const canvasRef = useRef<HTMLDivElement>(null);
  const {
    connectingFromId,
    runConsoleOpen,
    runLogs,
    designerEdges,
    designerNodes,
    handleAnchorClick,
    handleCanvasDrop,
    handleDragStartFromPool,
    handleNodeMouseDown,
    handleStartRun,
    isRunning,
    nodeConfigModalOpen,
    nodeToConfig,
    setConnectingFromId,
    setRunConsoleOpen,
    setRunLogs,
    setDesignerEdges,
    setDesignerNodes,
    setIsRunning,
    setNodeConfigModalOpen,
    setNodeToConfig,
    toggleEdgeStrategy,
  } = useSchedulerDesignerState({
    canvasRef,
    channelsList,
    selectedWorkflow,
    showToast,
  });
  const nodeFlinkJobsQuery = useListJobs(
    {
      isPager: 1,
      page: 1,
      size: 100,
      keyword: debouncedNodeJobKeyword.trim() || undefined,
    },
    {
      query: {
        enabled: nodeConfigModalOpen && Boolean(debouncedNodeJobKeyword.trim()),
      },
    },
  );
  const nodeAtomicJobs = useMemo(
    () =>
      (nodeFlinkJobsQuery.data?.list ?? [])
        .map(toAtomicJob)
        .filter((job): job is NonNullable<typeof job> => Boolean(job)),
    [nodeFlinkJobsQuery.data?.list],
  );
  const nodeModalJobs = useMemo(() => {
    if (!nodeJobKeyword.trim()) return atomicJobs;
    const selectedJob = atomicJobs.find((job) => job.id === nodeToConfig?.jobId);
    if (!selectedJob || nodeAtomicJobs.some((job) => job.id === selectedJob.id)) return nodeAtomicJobs;
    return [selectedJob, ...nodeAtomicJobs];
  }, [atomicJobs, nodeAtomicJobs, nodeJobKeyword, nodeToConfig?.jobId]);
  const {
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
  } = useSchedulerExecutionLogsState({
    setSelectedWorkflow,
  });

  const { cancelExecutionPolling, startWorkflowPolling } = useSchedulerExecutionPolling({
    isViewingExecution,
    setDesignerNodes,
    setIsRunning,
    setRunLogs,
    setRunningExecutionId,
    setRunningWorkflowId,
    showToast,
    updateSelectedExecutionDetails,
  });
  const {
    createModalOpen,
    creatingWorkflow,
    workflowToCopy,
    handleOpenCopyModal,
    deleteConfirmOpen,
    handleConfirmCreateWorkflow,
    handleConfirmDeleteWorkflow,
    handleClearWorkflowFilters,
    handleOpenCreateModal,
    handleOpenScheduleConfig,
    handleRequestDelete,
    handleRefreshWorkflows,
    saveWorkflowConfigFields,
    handleWorkflowAlertFilterChange,
    handleWorkflowExecutionFilterChange,
    handleWorkflowSortChange,
    handleToggleWorkflowStatus,
    handleWorkflowPageSizeChange,
    handleWorkflowSearchChange,
    handleWorkflowStatusFilterChange,
    newWorkflowDesc,
    newWorkflowName,
    workflowConfigModalOpen,
    setCreateModalOpen,
    setDeleteConfirmOpen,
    setNewWorkflowDesc,
    setNewWorkflowName,
    setWorkflowConfigModalOpen,
    setWorkflowPage,
    setWorkflowConfigMode,
    setWorkflowToConfig,
    setWorkflowToDelete,
    workflowAlertFilter,
    workflowConfigMode,
    workflowExecutionFilter,
    workflowKeyword,
    workflowPage,
    workflowPageCount,
    workflowPageSize,
    workflowRows,
    workflowSortField,
    workflowSortOrder,
    workflowStatusFilter,
    workflowToConfig,
    workflowToDelete,
    workflowTotal,
    workflowsLoading,
    workflowsRefreshing,
    workflowsError,
    workflowsLicenseError,
  } = useSchedulerWorkflowState({
    selectedWorkflow,
    setSelectedWorkflow,
    showToast,
  });
  const {
    handleConfirmSaveVersion,
    handleRollbackVersion,
    handleSaveClick,
    historyModalOpen,
    saveRemarkModalOpen,
    setHistoryModalOpen,
    setSaveRemarkModalOpen,
    setVersionRemark,
    versionRemark,
    workflowVersions,
    rollbackVersionId,
  } = useSchedulerVersionState({
    designerEdges,
    designerNodes,
    selectedWorkflow,
    setSelectedWorkflow,
    showToast,
  });
  const currentDraftFingerprint = useMemo(
    () => (selectedWorkflow ? draftFingerprint(selectedWorkflow, designerNodes, designerEdges) : null),
    [designerEdges, designerNodes, selectedWorkflow],
  );
  const draftBaselineReady = selectedWorkflow !== null && savedDraftFingerprint !== null;
  const hasUnsavedDraftChanges = draftBaselineReady && currentDraftFingerprint !== savedDraftFingerprint;
  const latestPublishedSnapshot = selectedWorkflow?.id
    ? workflowVersions[selectedWorkflow.id]?.[0]
    : undefined;
  const publishedDraftFingerprint = useMemo(() => {
    if (!selectedWorkflow || !latestPublishedSnapshot) return null;
    return draftFingerprint(
      {
        ...selectedWorkflow,
        ...latestPublishedSnapshot.workflowConfig,
        variables: latestPublishedSnapshot.variables,
      },
      latestPublishedSnapshot.nodes,
      latestPublishedSnapshot.edges,
    );
  }, [latestPublishedSnapshot, selectedWorkflow]);
  const publishedWorkflowConfigFingerprint =
    selectedWorkflow && latestPublishedSnapshot?.workflowConfig
      ? workflowConfigFingerprint({ ...selectedWorkflow, ...latestPublishedSnapshot.workflowConfig })
      : null;
  const currentWorkflowConfigFingerprint = selectedWorkflow
    ? workflowConfigFingerprint(selectedWorkflow)
    : null;
  const hasUnpublishedDraftChanges = Boolean(
    currentDraftFingerprint &&
      (draftChangedSincePublish ||
        !selectedWorkflow?.latestVersion?.trim() ||
        (publishedDraftFingerprint !== null && currentDraftFingerprint !== publishedDraftFingerprint) ||
        (publishedWorkflowConfigFingerprint !== null &&
          currentWorkflowConfigFingerprint !== publishedWorkflowConfigFingerprint)),
  );
  // The publish dot represents persisted draft changes, not transient canvas
  // edits. Auto-layout changes remain unsaved until the user clicks Save Draft.
  const savedDraftDiffersFromPublished = Boolean(
    savedDraftFingerprint && publishedDraftFingerprint && savedDraftFingerprint !== publishedDraftFingerprint,
  );
  const showPublishAttention = draftChangedSincePublish || savedDraftDiffersFromPublished;

  const replaceSchedulerUrl = useCallback(
    (nextViewMode: 'workflows' | 'designer', workflowId?: number) => {
      const nextUrl = buildSchedulerWorkspaceUrl(pathname, searchParams.toString(), nextViewMode, workflowId);
      router.replace(nextUrl, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const pushSchedulerUrl = useCallback(
    (nextViewMode: 'workflows' | 'designer', workflowId?: number) => {
      const nextUrl = buildSchedulerWorkspaceUrl(pathname, searchParams.toString(), nextViewMode, workflowId);
      router.push(nextUrl, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const resetDesignerState = useCallback(() => {
    cancelExecutionPolling();
    loadingDesignerWorkflowIdRef.current = null;
    loadedDesignerWorkflowIdRef.current = null;
    setViewMode('workflows');
    setSelectedWorkflow(null);
    setDesignerNodes([]);
    setDesignerEdges([]);
    setConnectingFromId(null);
    setSavedDraftFingerprint(null);
    setDraftChangedSincePublish(false);
    setIsRunning(false);
    setRunningWorkflowId(null);
    setRunningExecutionId(null);
    setRunConsoleOpen(false);
    setRunLogs([]);
  }, [
    cancelExecutionPolling,
    setConnectingFromId,
    setDesignerEdges,
    setDesignerNodes,
    setIsRunning,
    setRunConsoleOpen,
    setRunLogs,
  ]);

  const leaveDesigner = useCallback(() => {
    if (hasUnsavedDraftChanges) {
      setPendingDesignerNavigation({ mode: 'workflows' });
      return;
    }
    replaceSchedulerUrl('workflows');
    resetDesignerState();
  }, [hasUnsavedDraftChanges, replaceSchedulerUrl, resetDesignerState]);

  const openWorkflowDesignerById = useCallback(
    async (workflowId: number, initialWorkflow?: Workflow, syncUrl = true) => {
      if (workflowId <= 0) return;

      async function recoverLoadedWorkflowExecution(workflow: Workflow) {
        try {
          let executions = await listSchedulerExecutions({
            isPager: 1,
            page: 1,
            size: 1,
            status: 'RUNNING',
            workflowId: workflow.id,
          });
          if (
            loadedDesignerWorkflowIdRef.current !== workflow.id ||
            loadingDesignerWorkflowIdRef.current !== null
          )
            return;
          if (!(executions.list ?? []).some((execution) => execution.id)) {
            executions = await listSchedulerExecutions({
              isPager: 1,
              page: 1,
              size: 1,
              status: 'PENDING',
              workflowId: workflow.id,
            });
          }
          if (
            loadedDesignerWorkflowIdRef.current !== workflow.id ||
            loadingDesignerWorkflowIdRef.current !== null
          )
            return;
          const activeExecution = (executions.list ?? []).find((execution) => execution.id);
          if (!activeExecution?.id) return;
          setRunningWorkflowId(workflow.id);
          setRunningExecutionId(activeExecution.id);
          setIsRunning(true);
          setRunConsoleOpen(true);
          const [nodeRows, logRows] = await Promise.all([
            listSchedulerNodeExecutions(activeExecution.id),
            listSchedulerExecutionLogs(activeExecution.id),
          ]);
          if (
            loadedDesignerWorkflowIdRef.current !== workflow.id ||
            loadingDesignerWorkflowIdRef.current !== null
          )
            return;
          setRunLogs([
            `[${formatSchedulerTime()}] [SYSTEM] 已恢复工作流「${workflow.name}」的运行实例: ${activeExecution.id} | 状态: ${activeExecution.status ?? 'RUNNING'}`,
            ...formatExecutionLogs(workflow, logRows),
          ]);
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
          void startWorkflowPolling(workflow, activeExecution.id);
        } catch (error) {
          setRunLogs((prev) => [
            ...prev,
            `[${formatSchedulerTime()}] [WARNING] ${getErrorMessage(error, '恢复工作流运行状态失败')}`,
          ]);
        }
      }

      loadingDesignerWorkflowIdRef.current = workflowId;
      cancelExecutionPolling();
      if (syncUrl) pushSchedulerUrl('designer', workflowId);
      if (initialWorkflow) setSelectedWorkflow(initialWorkflow);
      setViewMode('designer');
      setDesignerNodes([]);
      setDesignerEdges([]);
      setSavedDraftFingerprint(null);
      setIsRunning(false);
      setRunningWorkflowId(null);
      setRunningExecutionId(null);
      setRunConsoleOpen(false);
      setRunLogs([]);

      try {
        const definition = await getSchedulerWorkflowDefinition(workflowId);
        if (loadingDesignerWorkflowIdRef.current !== workflowId) return;
        const loadedNodes = (definition.nodes ?? []).map(toNode);
        const loadedEdges = (definition.edges ?? []).map(toEdge);
        setDesignerNodes(loadedNodes);
        setDesignerEdges(loadedEdges);
        const nextWorkflow = toWorkflowFromDefinition(definition);
        if (nextWorkflow) {
          setSelectedWorkflow(nextWorkflow);
          setSavedDraftFingerprint(draftFingerprint(nextWorkflow, loadedNodes, loadedEdges));
          setDraftChangedSincePublish(false);
        }
        loadedDesignerWorkflowIdRef.current = workflowId;
        if (nextWorkflow) void recoverLoadedWorkflowExecution(nextWorkflow);
      } catch {
        if (loadingDesignerWorkflowIdRef.current !== workflowId) return;
        showToast('加载工作流编排失败');
        replaceSchedulerUrl('workflows');
        setSelectedWorkflow(null);
        setSavedDraftFingerprint(null);
        setDraftChangedSincePublish(false);
        setViewMode('workflows');
        setDesignerNodes([]);
        setDesignerEdges([]);
        setIsRunning(false);
        setRunningWorkflowId(null);
        setRunningExecutionId(null);
        setRunConsoleOpen(false);
        setRunLogs([]);
      } finally {
        if (loadingDesignerWorkflowIdRef.current === workflowId) {
          loadingDesignerWorkflowIdRef.current = null;
        }
      }
    },
    [
      replaceSchedulerUrl,
      pushSchedulerUrl,
      setDesignerEdges,
      setDesignerNodes,
      setIsRunning,
      setRunConsoleOpen,
      setRunLogs,
      startWorkflowPolling,
      showToast,
      cancelExecutionPolling,
    ],
  );

  useEffect(() => {
    if (!hasUnsavedDraftChanges) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [hasUnsavedDraftChanges]);

  const modeFromUrl = searchParams.get(SCHEDULER_MODE_PARAM);
  const workflowIdFromUrl = Number(searchParams.get(SCHEDULER_WORKFLOW_ID_PARAM));

  useEffect(() => {
    const hasDesignerUrl =
      modeFromUrl === 'designer' && Number.isInteger(workflowIdFromUrl) && workflowIdFromUrl > 0;
    if (!hasDesignerUrl) {
      loadingDesignerWorkflowIdRef.current = null;
      if (viewMode === 'designer') {
        if (hasUnsavedDraftChanges) {
          setPendingDesignerNavigation({ mode: 'workflows' });
          if (selectedWorkflow?.id) replaceSchedulerUrl('designer', selectedWorkflow.id);
          return;
        }
        resetDesignerState();
      }
      return;
    }

    if (
      viewMode === 'designer' &&
      selectedWorkflow?.id === workflowIdFromUrl &&
      loadedDesignerWorkflowIdRef.current === workflowIdFromUrl
    ) {
      return;
    }

    if (loadingDesignerWorkflowIdRef.current === workflowIdFromUrl) {
      return;
    }

    if (viewMode === 'designer' && selectedWorkflow?.id !== workflowIdFromUrl && hasUnsavedDraftChanges) {
      setPendingDesignerNavigation({ mode: 'designer', workflowId: workflowIdFromUrl });
      if (selectedWorkflow?.id) replaceSchedulerUrl('designer', selectedWorkflow.id);
      return;
    }

    void openWorkflowDesignerById(workflowIdFromUrl, undefined, false);
  }, [
    hasUnsavedDraftChanges,
    modeFromUrl,
    openWorkflowDesignerById,
    replaceSchedulerUrl,
    resetDesignerState,
    selectedWorkflow?.id,
    viewMode,
    workflowIdFromUrl,
  ]);

  async function saveCurrentDefinition(
    workflow = selectedWorkflow,
    nodes = designerNodes,
    edges = designerEdges,
  ): Promise<Workflow | null> {
    if (!workflow) return null;
    if (workflowRows.length > 0 && !workflowRows.some((row) => row.id === workflow.id)) {
      setSelectedWorkflow(null);
      setSavedDraftFingerprint(null);
      setDesignerNodes([]);
      setDesignerEdges([]);
      setViewMode('workflows');
      showToast('当前工作流已不存在，请从列表重新打开');
      return null;
    }
    try {
      const definition = await updateDefinitionMutation.mutateAsync({
        id: workflow.id,
        data: toDefinitionRequest(workflow, nodes, edges),
      });
      const nextWorkflow = toWorkflowFromDefinition(definition);
      const savedNodes = (definition.nodes ?? []).map(toNode);
      const savedEdges = (definition.edges ?? []).map(toEdge);
      if (nextWorkflow) setSelectedWorkflow(nextWorkflow);
      setDesignerNodes(savedNodes);
      setDesignerEdges(savedEdges);
      setSavedDraftFingerprint(draftFingerprint(nextWorkflow ?? workflow, savedNodes, savedEdges));
      setDraftChangedSincePublish(true);
      void queryClient.invalidateQueries({ queryKey: getListSchedulerWorkflowsQueryKey() });
      return nextWorkflow ?? workflow;
    } catch (error) {
      showToast(getErrorMessage(error, '保存当前编排失败，请检查节点和依赖'));
      return null;
    }
  }

  async function saveWorkflowConfig() {
    if (workflowConfigMode === 'schedule') {
      await saveWorkflowConfigFields();
      return;
    }
    const updatedWorkflow = await saveWorkflowConfigFields({ deferCompletion: true });
    if (!updatedWorkflow) return;
    setDraftChangedSincePublish(true);
    const savedDefinition = await saveCurrentDefinition(updatedWorkflow, designerNodes, designerEdges);
    if (!savedDefinition) return;
    setWorkflowConfigModalOpen(false);
    setWorkflowToConfig(null);
    showToast('运行配置已保存到草稿，发布新版本后生效');
  }

  async function saveNodeConfig() {
    if (!nodeToConfig || !selectedWorkflow) return;
    const nextNodes = designerNodes.map((node) => (node.id === nodeToConfig.id ? { ...nodeToConfig } : node));
    setDesignerNodes(nextNodes);
    const saved = await saveCurrentDefinition(selectedWorkflow, nextNodes, designerEdges);
    if (!saved) return;
    setNodeConfigModalOpen(false);
    setNodeToConfig(null);
    showToast(`已保存节点「${nodeToConfig.jobName}」的运行策略；定时调度和运行发布版本需重新发布后生效`);
  }

  async function submitWorkflowRun(workflow: Workflow, mode: SchedulerRunRequest['mode']) {
    if (mode === RUN_MODE_PUBLISHED && !workflow.latestVersion?.trim()) {
      showToast(`工作流「${workflow.name}」尚未发布版本，请先发布后再运行`);
      return null;
    }
    if (mode === RUN_MODE_DRAFT && workflow.nodeCount === 0) {
      showToast('当前工作流没有节点，无法运行草稿');
      return null;
    }

    setRunningWorkflowId(workflow.id);
    try {
      const execution = await runWorkflowMutation.mutateAsync({ id: workflow.id, data: { mode } });
      if (!execution.id) {
        showToast('后端未返回执行实例 ID，无法跟踪运行状态');
        setRunningWorkflowId(null);
        setRunningExecutionId(null);
        return null;
      }
      setRunningExecutionId(execution.id);
      showToast(`工作流「${workflow.name}」已提交${mode === RUN_MODE_PUBLISHED ? '发布版本' : '草稿'}运行`);
      void startWorkflowPolling(workflow, execution.id);
      return execution;
    } catch (error) {
      showToast(getErrorMessage(error, '工作流运行失败'));
      setRunningWorkflowId(null);
      setRunningExecutionId(null);
      return null;
    }
  }

  async function runWorkflowFromList(workflow: Workflow) {
    setRunMenuOpen(false);
    await submitWorkflowRun(workflow, RUN_MODE_PUBLISHED);
  }

  async function runDraftWorkflow() {
    setRunMenuOpen(false);
    if (designerNodes.length === 0) {
      showToast('当前工作流没有节点，无法运行');
      return;
    }
    const saved = await saveCurrentDefinition();
    if (!saved) return;
    const execution = await submitWorkflowRun(saved, RUN_MODE_DRAFT);
    if (execution) handleStartRun(execution);
  }

  async function runPublishedWorkflow() {
    setRunMenuOpen(false);
    if (!selectedWorkflow) return;
    const execution = await submitWorkflowRun(selectedWorkflow, RUN_MODE_PUBLISHED);
    if (execution) handleStartRun(execution);
  }

  async function cancelRunningWorkflow(reason = ''): Promise<boolean> {
    if (!runningExecutionId) {
      showToast('当前没有可取消的运行实例');
      return false;
    }
    try {
      await cancelExecutionMutation.mutateAsync({ id: runningExecutionId, data: { reason: reason.trim() || undefined } });
      showToast('已提交取消运行请求');
      await queryClient.invalidateQueries({ queryKey: getListSchedulerWorkflowsQueryKey() });
      return true;
    } catch (error) {
      showToast(getErrorMessage(error, '取消运行失败'));
      return false;
    }
  }

  function autoLayoutWorkflow() {
    if (designerNodes.length < 2 || isRunning) return;
    const nodeIds = new Set(designerNodes.map((node) => node.id));
    const indegree = new Map(designerNodes.map((node) => [node.id, 0]));
    const outgoing = new Map(designerNodes.map((node) => [node.id, [] as string[]]));
    designerEdges.forEach((edge) => {
      if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to)) return;
      indegree.set(edge.to, (indegree.get(edge.to) ?? 0) + 1);
      outgoing.get(edge.from)?.push(edge.to);
    });
    const layer = new Map(designerNodes.map((node) => [node.id, 0]));
    const queue = designerNodes
      .filter((node) => (indegree.get(node.id) ?? 0) === 0)
      .sort(
        (left, right) => left.y - right.y || left.x - right.x || left.jobName.localeCompare(right.jobName),
      );
    const visited = new Set<string>();
    while (queue.length) {
      const current = queue.shift();
      if (!current || visited.has(current.id)) continue;
      visited.add(current.id);
      (outgoing.get(current.id) ?? []).forEach((nextId) => {
        layer.set(nextId, Math.max(layer.get(nextId) ?? 0, (layer.get(current.id) ?? 0) + 1));
        const nextDegree = (indegree.get(nextId) ?? 0) - 1;
        indegree.set(nextId, nextDegree);
        if (nextDegree === 0) queue.push(designerNodes.find((node) => node.id === nextId)!);
      });
    }
    const columns = new Map<number, WorkflowNode[]>();
    designerNodes.forEach((node) => {
      const column = visited.has(node.id) ? (layer.get(node.id) ?? 0) : 0;
      const nodes = columns.get(column) ?? [];
      nodes.push(node);
      columns.set(column, nodes);
    });
    columns.forEach((nodes) =>
      nodes.sort(
        (left, right) => left.y - right.y || left.x - right.x || left.jobName.localeCompare(right.jobName),
      ),
    );
    const nextNodes = designerNodes.map((node) => {
      const column = [...columns.entries()].find(([, nodes]) => nodes.some((item) => item.id === node.id));
      const row = column ? column[1].findIndex((item) => item.id === node.id) : 0;
      return { ...node, x: 60 + (column?.[0] ?? 0) * 340, y: 80 + row * 210 };
    });
    setDesignerNodes(nextNodes);
    setConnectingFromId(null);
    showToast('已按依赖关系整理节点位置');
  }

  return {
    autoLayoutWorkflow,
    viewMode,
    selectedWorkflow,
    draftBaselineReady,
    hasUnsavedDraftChanges,
    hasUnpublishedDraftChanges,
    leaveDesigner,
    isRunning,
    setHistoryModalOpen,
    setWorkflowToConfig,
    setWorkflowConfigMode,
    setWorkflowConfigModalOpen,
    cancelRunningWorkflow,
    runningExecutionId,
    cancelExecutionMutation,
    openWorkflowExecutionLogs,
    runMenuTriggerRef,
    setRunMenuOpen,
    runWorkflowMutation,
    runMenuOpen,
    runDraftWorkflow,
    runPublishedWorkflow,
    saveCurrentDefinition,
    updateDefinitionMutation,
    handleSaveClick,
    showPublishAttention,
    channelsList,
    workflowAlertFilter,
    workflowExecutionFilter,
    workflowsLoading,
    handleWorkflowAlertFilterChange,
    handleClearWorkflowFilters,
    handleOpenCreateModal,
    handleRequestDelete,
    openWorkflowDesignerById,
    handleWorkflowExecutionFilterChange,
    setWorkflowPage,
    handleRefreshWorkflows,
    setPlatformOpen,
    handleOpenScheduleConfig,
    runWorkflowFromList,
    runningWorkflowId,
    workflowsRefreshing,
    handleWorkflowSearchChange,
    handleWorkflowSortChange,
    handleWorkflowStatusFilterChange,
    handleToggleWorkflowStatus,
    workflowPage,
    workflowPageCount,
    workflowPageSize,
    workflowRows,
    workflowKeyword,
    handleWorkflowPageSizeChange,
    workflowSortField,
    workflowSortOrder,
    workflowStatusFilter,
    workflowTotal,
    workflowsError,
    workflowsLicenseError,
    atomicJobs,
    canvasRef,
    connectingFromId,
    runConsoleOpen,
    runLogs,
    designerEdges,
    designerNodes,
    jobKeyword,
    flinkJobsQuery,
    handleAnchorClick,
    setConnectingFromId,
    handleCanvasDrop,
    setRunLogs,
    setRunConsoleOpen,
    setDesignerEdges,
    showToast,
    setDesignerNodes,
    handleDragStartFromPool,
    setJobKeyword,
    setNodeJobKeyword,
    setDebouncedNodeJobKeyword,
    setNodeToConfig,
    atomicJobById,
    setNodeConfigModalOpen,
    handleNodeMouseDown,
    toggleEdgeStrategy,
    deleteConfirmOpen,
    workflowToDelete,
    setDeleteConfirmOpen,
    setWorkflowToDelete,
    handleConfirmDeleteWorkflow,
    nodeModalJobs,
    nodeJobKeyword,
    nodeFlinkJobsQuery,
    nodeConfigModalOpen,
    nodeToConfig,
    saveNodeConfig,
    historyModalOpen,
    workflowVersions,
    setPendingRollbackSnapshot,
    setPendingDesignerNavigation,
    pendingDesignerNavigation,
    replaceSchedulerUrl,
    resetDesignerState,
    pendingRollbackSnapshot,
    rollbackVersionId,
    handleRollbackVersion,
    saveRemarkModalOpen,
    versionRemark,
    setVersionRemark,
    setSaveRemarkModalOpen,
    handleConfirmSaveVersion,
    setDraftChangedSincePublish,
    workflowConfigMode,
    workflowConfigModalOpen,
    workflowToConfig,
    saveWorkflowConfig,
    createModalOpen,
    creatingWorkflow,
    workflowToCopy,
    handleOpenCopyModal,
    newWorkflowName,
    newWorkflowDesc,
    setCreateModalOpen,
    handleConfirmCreateWorkflow,
    setNewWorkflowName,
    setNewWorkflowDesc,
    executionLogsOpen,
    executionLogsWorkflow,
    executionRows,
    selectedExecutionId,
    executionLogRows,
    executionNodeRows,
    executionLogsLoading,
    executionDetailsLoading,
    executionDetailsError,
    closeExecutionLogs,
    loadExecutionDetails,
  };
}
