'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronDown, Clock, History, Play, RefreshCw, Rocket, Save, Terminal, X } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button, ConfirmModal, Tooltip } from '@/components/ui';
import { FloatingMenu } from '@/components/ui/floating-menu';
import {
  getListSchedulerWorkflowsQueryKey,
  getSchedulerWorkflowDefinition,
  listJobSummaries,
  listSchedulerExecutionLogs,
  listSchedulerExecutions,
  listSchedulerNodeExecutions,
  useListJobs,
  useListNotificationChannels,
  useCancelSchedulerExecution,
  useRunSchedulerWorkflow,
  useUpdateSchedulerWorkflowDefinition,
} from '@/shared/api';
import { toAtomicJob, toDefinitionRequest, toEdge, toNode, toWorkflowFromDefinition } from '@/features/scheduler/api-adapters';
import { CreateWorkflowModal, NodeConfigModal, WorkflowConfigModal } from '@/features/scheduler/components/scheduler-config-modals';
import { SchedulerExecutionLogsModal } from '@/features/scheduler/components/scheduler-execution-logs-modal';
import { DeleteWorkflowModal } from '@/features/scheduler/components/scheduler-feedback';
import { HistoryVersionsModal, SaveVersionModal } from '@/features/scheduler/components/scheduler-history-modals';
import { WorkflowDesignerView } from '@/features/scheduler/components/scheduler-workflow-designer-view';
import { WorkflowListView } from '@/features/scheduler/components/scheduler-workflow-list-view';
import { useSchedulerDesignerState } from '@/features/scheduler/hooks/use-scheduler-designer-state';
import { useSchedulerExecutionLogsState } from '@/features/scheduler/hooks/use-scheduler-execution-logs-state';
import { useSchedulerExecutionPolling } from '@/features/scheduler/hooks/use-scheduler-execution-polling';
import { useSchedulerVersionState } from '@/features/scheduler/hooks/use-scheduler-version-state';
import { useSchedulerWorkflowState } from '@/features/scheduler/hooks/use-scheduler-workflow-state';
import type { VersionSnapshot, Workflow, WorkflowEdge, WorkflowNode } from '@/features/scheduler/types';
import { formatBackendUtcDuration } from '@/lib/date';
import { getErrorMessage } from '@/lib/error-message';
import type { SchedulerRunRequest } from '@/shared/api';
import { collectAllPages } from '@/shared/api/pagination';
import { getStoredTenantSlug } from '@/shared/tenant/storage';
import { useUIStore } from '@/stores/ui-store';
import { draftFingerprint, formatExecutionLogs, formatSchedulerTime, workflowConfigFingerprint } from '@/features/scheduler/lib/runtime';

const MODE_PARAM = 'mode';
const WORKFLOW_ID_PARAM = 'workflowId';
const RUN_MODE_DRAFT: SchedulerRunRequest['mode'] = 'DRAFT';
const RUN_MODE_PUBLISHED: SchedulerRunRequest['mode'] = 'PUBLISHED';
type PendingDesignerNavigation =
  | { mode: 'workflows' }
  | { mode: 'designer'; workflowId: number };

export function SchedulerWorkspace() {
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
    queryFn: () => collectAllPages(
      (page, size) => listJobSummaries({ page, size }),
      (job) => job.id,
    ),
  });
  const atomicJobs = useMemo(
    () => (flinkJobsQuery.data ?? []).map(toAtomicJob).filter((job): job is NonNullable<typeof job> => Boolean(job)),
    [flinkJobsQuery.data],
  );
  const atomicJobById = useMemo(() => new Map(atomicJobs.map((job) => [job.id, job])), [atomicJobs]);
  const updateDefinitionMutation = useUpdateSchedulerWorkflowDefinition();
  const runWorkflowMutation = useRunSchedulerWorkflow();
  const cancelExecutionMutation = useCancelSchedulerExecution();

  const [viewMode, setViewMode] = useState<'workflows' | 'designer'>('workflows');
  const [selectedWorkflow, setSelectedWorkflow] = useState<Workflow | null>(null);
  const [pendingDesignerNavigation, setPendingDesignerNavigation] = useState<PendingDesignerNavigation | null>(null);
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
  const nodeFlinkJobsQuery = useListJobs({
    isPager: 1,
    page: 1,
    size: 100,
    keyword: debouncedNodeJobKeyword.trim() || undefined,
  }, {
    query: {
      enabled: nodeConfigModalOpen && Boolean(debouncedNodeJobKeyword.trim()),
    },
  });
  const nodeAtomicJobs = useMemo(
    () => (nodeFlinkJobsQuery.data?.list ?? []).map(toAtomicJob).filter((job): job is NonNullable<typeof job> => Boolean(job)),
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

  const {
    cancelExecutionPolling,
    startWorkflowPolling,
  } = useSchedulerExecutionPolling({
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
    () => selectedWorkflow ? draftFingerprint(selectedWorkflow, designerNodes, designerEdges) : null,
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
      { ...selectedWorkflow, ...latestPublishedSnapshot.workflowConfig, variables: latestPublishedSnapshot.variables },
      latestPublishedSnapshot.nodes,
      latestPublishedSnapshot.edges,
    );
  }, [latestPublishedSnapshot, selectedWorkflow]);
  const publishedWorkflowConfigFingerprint = selectedWorkflow && latestPublishedSnapshot?.workflowConfig
    ? workflowConfigFingerprint({ ...selectedWorkflow, ...latestPublishedSnapshot.workflowConfig })
    : null;
  const currentWorkflowConfigFingerprint = selectedWorkflow ? workflowConfigFingerprint(selectedWorkflow) : null;
  const hasUnpublishedDraftChanges = Boolean(
    currentDraftFingerprint && (
      draftChangedSincePublish
      ||
      !selectedWorkflow?.latestVersion?.trim()
      || (publishedDraftFingerprint !== null && currentDraftFingerprint !== publishedDraftFingerprint)
      || (publishedWorkflowConfigFingerprint !== null && currentWorkflowConfigFingerprint !== publishedWorkflowConfigFingerprint)
    ),
  );
  // The publish dot represents persisted draft changes, not transient canvas
  // edits. Auto-layout changes remain unsaved until the user clicks Save Draft.
  const savedDraftDiffersFromPublished = Boolean(
    savedDraftFingerprint && publishedDraftFingerprint && savedDraftFingerprint !== publishedDraftFingerprint,
  );
  const showPublishAttention = draftChangedSincePublish || savedDraftDiffersFromPublished;

  const replaceSchedulerUrl = useCallback((nextViewMode: 'workflows' | 'designer', workflowId?: number) => {
    const nextParams = new URLSearchParams(searchParams.toString());
    if (nextViewMode === 'designer' && workflowId) {
      nextParams.set(MODE_PARAM, 'designer');
      nextParams.set(WORKFLOW_ID_PARAM, String(workflowId));
    } else {
      nextParams.delete(MODE_PARAM);
      nextParams.delete(WORKFLOW_ID_PARAM);
    }
    const nextQuery = nextParams.toString();
    router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname, { scroll: false });
  }, [pathname, router, searchParams]);

  const pushSchedulerUrl = useCallback((nextViewMode: 'workflows' | 'designer', workflowId?: number) => {
    const nextParams = new URLSearchParams(searchParams.toString());
    if (nextViewMode === 'designer' && workflowId) {
      nextParams.set(MODE_PARAM, 'designer');
      nextParams.set(WORKFLOW_ID_PARAM, String(workflowId));
    } else {
      nextParams.delete(MODE_PARAM);
      nextParams.delete(WORKFLOW_ID_PARAM);
    }
    const nextQuery = nextParams.toString();
    router.push(nextQuery ? `${pathname}?${nextQuery}` : pathname, { scroll: false });
  }, [pathname, router, searchParams]);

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
  }, [cancelExecutionPolling, setConnectingFromId, setDesignerEdges, setDesignerNodes, setIsRunning, setRunConsoleOpen, setRunLogs]);

  const leaveDesigner = useCallback(() => {
    if (hasUnsavedDraftChanges) {
      setPendingDesignerNavigation({ mode: 'workflows' });
      return;
    }
    replaceSchedulerUrl('workflows');
    resetDesignerState();
  }, [hasUnsavedDraftChanges, replaceSchedulerUrl, resetDesignerState]);


  const openWorkflowDesignerById = useCallback(async (workflowId: number, initialWorkflow?: Workflow, syncUrl = true) => {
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
        if (loadedDesignerWorkflowIdRef.current !== workflow.id || loadingDesignerWorkflowIdRef.current !== null) return;
        if (!(executions.list ?? []).some((execution) => execution.id)) {
          executions = await listSchedulerExecutions({
            isPager: 1,
            page: 1,
            size: 1,
            status: 'PENDING',
            workflowId: workflow.id,
          });
        }
        if (loadedDesignerWorkflowIdRef.current !== workflow.id || loadingDesignerWorkflowIdRef.current !== null) return;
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
        if (loadedDesignerWorkflowIdRef.current !== workflow.id || loadingDesignerWorkflowIdRef.current !== null) return;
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
        setRunLogs((prev) => [...prev, `[${formatSchedulerTime()}] [WARNING] ${getErrorMessage(error, '恢复工作流运行状态失败')}`]);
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
  }, [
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
  ]);

  useEffect(() => {
    if (!hasUnsavedDraftChanges) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [hasUnsavedDraftChanges]);

  const modeFromUrl = searchParams.get(MODE_PARAM);
  const workflowIdFromUrl = Number(searchParams.get(WORKFLOW_ID_PARAM));

  useEffect(() => {
    const hasDesignerUrl = modeFromUrl === 'designer' && Number.isInteger(workflowIdFromUrl) && workflowIdFromUrl > 0;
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
      viewMode === 'designer'
      && selectedWorkflow?.id === workflowIdFromUrl
      && loadedDesignerWorkflowIdRef.current === workflowIdFromUrl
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
      if (nextWorkflow) setSelectedWorkflow(nextWorkflow);
      setSavedDraftFingerprint(draftFingerprint(nextWorkflow ?? workflow, nodes, edges));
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

  async function cancelRunningWorkflow() {
    if (!runningExecutionId) {
      showToast('当前没有可取消的运行实例');
      return;
    }
    try {
      await cancelExecutionMutation.mutateAsync({ id: runningExecutionId });
      showToast('已提交取消运行请求');
      await queryClient.invalidateQueries({ queryKey: getListSchedulerWorkflowsQueryKey() });
    } catch (error) {
      showToast(getErrorMessage(error, '取消运行失败'));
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
      .sort((left, right) => left.y - right.y || left.x - right.x || left.jobName.localeCompare(right.jobName));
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
    columns.forEach((nodes) => nodes.sort((left, right) => left.y - right.y || left.x - right.x || left.jobName.localeCompare(right.jobName)));
    const nextNodes = designerNodes.map((node) => {
      const column = [...columns.entries()].find(([, nodes]) => nodes.some((item) => item.id === node.id));
      const row = column ? column[1].findIndex((item) => item.id === node.id) : 0;
      return { ...node, x: 60 + (column?.[0] ?? 0) * 340, y: 80 + row * 210 };
    });
    setDesignerNodes(nextNodes);
    setConnectingFromId(null);
    showToast('已按依赖关系整理节点位置');
  }

  return (
    <main className={`${viewMode === 'designer' ? 'flex h-[calc(100vh-4rem)] min-h-0 flex-col overflow-hidden' : 'min-h-0 overflow-y-auto'} px-6 py-5 lg:px-8 animate-in fade-in-50 duration-200`}>
      <div className={`${viewMode === 'designer' ? 'mb-3 shrink-0 pb-3' : 'mb-6 pb-4'} flex flex-col gap-4 border-b border-border`}>
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-primary shadow-sm">
              <Calendar className="h-4 w-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">任务调度</h1>
          </div>
          <p className={`${viewMode === 'designer' ? 'hidden' : 'mt-1.5'} text-sm text-muted-foreground`}>
            以开发与运维视图中的 Flink 作业为原子节点，管理工作流编排、依赖关系、调度策略和运行观测。
          </p>
        </div>

        {viewMode === 'designer' && selectedWorkflow && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-white px-3 py-2 shadow-sm">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
                <span>当前编排</span>
                {draftBaselineReady ? (
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${hasUnsavedDraftChanges ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-100' : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100'}`}>
                    {hasUnsavedDraftChanges ? '未保存' : !selectedWorkflow.latestVersion?.trim() ? '未发布' : hasUnpublishedDraftChanges ? '待发布' : '已发布'}
                  </span>
                ) : null}
              </div>
              <div className="truncate text-sm font-bold text-slate-900">{selectedWorkflow.name}</div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                onClick={leaveDesigner}
                variant="secondary"
                size="sm"
                title={isRunning ? '返回列表（后台运行不会被取消）' : '返回工作流列表'}
              >
                返回列表
              </Button>
              <Button
                onClick={() => setHistoryModalOpen(true)}
                variant="secondary"
                size="sm"
                className="active:scale-95 transition-all"
                title={isRunning ? '查看历史版本（运行中仅允许查看，不可回滚）' : '查看历史版本'}
              >
                <History className="h-3.5 w-3.5" />
                历史版本
              </Button>
              <Button
                onClick={() => {
                  setWorkflowToConfig({ ...selectedWorkflow });
                  setWorkflowConfigMode('runtime');
                  setWorkflowConfigModalOpen(true);
                }}
                variant="secondary"
                size="sm"
                className="active:scale-95 transition-all"
                disabled={isRunning}
              >
                <Clock className="h-3.5 w-3.5" />
                运行配置
              </Button>
              <Button
                onClick={() => void cancelRunningWorkflow()}
                variant="secondary"
                size="sm"
                className="border-rose-200 text-rose-600 hover:bg-rose-50 active:scale-95 transition-all"
                disabled={!runningExecutionId || cancelExecutionMutation.isPending}
              >
                <X className="h-3.5 w-3.5" />
                取消运行
              </Button>
              <div className="relative">
                <Button
                  onClick={(event) => {
                    if (isRunning && runningExecutionId) {
                      void openWorkflowExecutionLogs(selectedWorkflow, runningExecutionId);
                      return;
                    }
                    runMenuTriggerRef.current = event.currentTarget;
                    setRunMenuOpen((open) => !open);
                  }}
                  disabled={runWorkflowMutation.isPending}
                  size="sm"
                  className="bg-amber-600 border-amber-700 text-white hover:bg-amber-500 active:scale-95 transition-all disabled:opacity-50"
                  title={isRunning && runningExecutionId ? '查看当前运行实例日志' : '选择运行草稿或发布版本'}
                  aria-expanded={runMenuOpen}
                >
                  {runWorkflowMutation.isPending ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : isRunning ? <Terminal className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  {runWorkflowMutation.isPending ? '提交中' : isRunning ? '查看运行' : '运行'}
                  {!isRunning ? <ChevronDown className="h-3.5 w-3.5" /> : null}
                </Button>
                <FloatingMenu
                  align="end"
                  className="overflow-hidden p-1"
                  onClose={() => setRunMenuOpen(false)}
                  open={runMenuOpen && !isRunning}
                  triggerRef={runMenuTriggerRef}
                  width={176}
                >
                    <Tooltip asChild content="保存当前编排后按草稿运行"><button
                      type="button"
                      onClick={() => void runDraftWorkflow()}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition-colors hover:bg-amber-50 hover:text-amber-700"

                    >
                      <Play className="h-3.5 w-3.5" />
                      运行草稿
                    </button></Tooltip>
                    <Tooltip asChild content={selectedWorkflow.latestVersion ? `运行最新发布版本 ${selectedWorkflow.latestVersion}` : '运行最新发布版本'}><button
                      type="button"
                      onClick={() => void runPublishedWorkflow()}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 hover:text-primary"

                    >
                      <Rocket className="h-3.5 w-3.5" />
                      运行发布版本
                    </button></Tooltip>
                </FloatingMenu>
              </div>
              <Button
                onClick={() => {
                  if (selectedWorkflow) void openWorkflowExecutionLogs(selectedWorkflow);
                }}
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
                onClick={() => void saveCurrentDefinition()}
                disabled={isRunning || updateDefinitionMutation.isPending || !hasUnsavedDraftChanges}
                title={hasUnsavedDraftChanges ? '保存当前草稿改动' : '当前草稿没有未保存改动'}
              >
                <Save className="h-3.5 w-3.5" />
                {updateDefinitionMutation.isPending ? '保存中' : hasUnsavedDraftChanges ? '保存草稿' : '已保存'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="relative active:scale-95 transition-all"
                onClick={async () => {
                  const saved = await saveCurrentDefinition();
                  if (saved) handleSaveClick();
                }}
                disabled={isRunning || updateDefinitionMutation.isPending}
                title={hasUnpublishedDraftChanges ? '发布版本：当前草稿与最新发布版本不一致' : '发布版本'}
              >
                <span className="relative inline-flex">
                  <Rocket className="h-3.5 w-3.5" />
                  {showPublishAttention ? <span aria-hidden="true" className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-white" /> : null}
                </span>
                发布版本
              </Button>
            </div>
          </div>
        )}
      </div>

      {viewMode === 'workflows' ? (
        <WorkflowListView
          channelsList={channelsList}
          alertFilter={workflowAlertFilter}
          executionFilter={workflowExecutionFilter}
          loading={workflowsLoading}
          onAlertFilterChange={handleWorkflowAlertFilterChange}
          onClearFilters={handleClearWorkflowFilters}
          onCreate={handleOpenCreateModal}
          onDelete={handleRequestDelete}
          onDesignerOpen={(workflow) => {
            void openWorkflowDesignerById(workflow.id, workflow);
          }}
          onExecutionFilterChange={handleWorkflowExecutionFilterChange}
          onLogsOpen={(workflow) => {
            void openWorkflowExecutionLogs(workflow);
          }}
          onPageChange={setWorkflowPage}
          onCancelRun={() => void cancelRunningWorkflow()}
          onRefresh={() => void handleRefreshWorkflows()}
          onOpenPlatformSettings={() => setPlatformOpen(true)}
          onScheduleOpen={handleOpenScheduleConfig}
          onRun={runWorkflowFromList}
          runningWorkflowId={runningWorkflowId}
          refreshing={workflowsRefreshing}
          onSearchChange={handleWorkflowSearchChange}
          onSortChange={handleWorkflowSortChange}
          onStatusFilterChange={handleWorkflowStatusFilterChange}
          onToggleStatus={handleToggleWorkflowStatus}
          page={workflowPage}
          pageCount={workflowPageCount}
          pageSize={workflowPageSize}
          rows={workflowRows}
          searchValue={workflowKeyword}
          setPageSize={handleWorkflowPageSizeChange}
          sortField={workflowSortField}
          sortOrder={workflowSortOrder}
          statusFilter={workflowStatusFilter}
          total={workflowTotal}
          workflowsError={workflowsError}
          workflowsLicenseError={workflowsLicenseError}
        />
      ) : null}

      {viewMode === 'designer' && selectedWorkflow ? (
        <div className="min-h-0 flex-1">
        <WorkflowDesignerView
          atomicJobs={atomicJobs}
          canvasRef={canvasRef}
          connectingFromId={connectingFromId}
          runConsoleOpen={runConsoleOpen}
          runLogs={runLogs}
          designerEdges={designerEdges}
          designerNodes={designerNodes}
          jobKeyword={jobKeyword}
          jobsLoading={flinkJobsQuery.isFetching}
          isRunning={isRunning}
          onAnchorClick={handleAnchorClick}
          onCanvasClick={() => setConnectingFromId(null)}
          onCanvasDrop={handleCanvasDrop}
          onClearLogs={() => setRunLogs([])}
          onCloseConsole={() => {
            setRunConsoleOpen(false);
          }}
          onDeleteEdge={(edge) => {
            setDesignerEdges((prev) => prev.filter((item) => !(item.from === edge.from && item.to === edge.to)));
            showToast('已成功断开任务依赖');
          }}
          onDeleteNode={(nodeId) => {
            setDesignerNodes((prev) => prev.filter((node) => node.id !== nodeId));
            setDesignerEdges((prev) => prev.filter((edge) => edge.from !== nodeId && edge.to !== nodeId));
            showToast('成功移除了任务节点');
          }}
          onDragStartFromPool={handleDragStartFromPool}
          onJobSearchChange={setJobKeyword}
          onNodeConfigOpen={(node) => {
            setNodeJobKeyword('');
            setDebouncedNodeJobKeyword('');
            setNodeToConfig({
              ...node,
              jobDescription: node.jobDescription ?? (node.jobId ? atomicJobById.get(node.jobId)?.desc : undefined),
            });
            setNodeConfigModalOpen(true);
          }}
          onNodeMouseDown={handleNodeMouseDown}
          onAutoLayout={autoLayoutWorkflow}
          onReorderExecutionOrder={(nextOrder) => {
            if (nextOrder.length === 0) return;
            const xStart = Math.max(40, Math.min(...nextOrder.map((node) => node.x)));
            const yStart = Math.max(80, Math.min(...nextOrder.map((node) => node.y)));
            const yOffsets = [0, 90, 0, -90];
            const strategyByPair = new Map<string, WorkflowEdge['strategy']>(
              designerEdges.map((edge) => [`${edge.from}->${edge.to}`, edge.strategy]),
            );
            const nextNodes = nextOrder.map((node, index) => ({
              ...node,
              x: xStart + index * 320,
              y: Math.max(40, yStart + yOffsets[index % yOffsets.length]),
            }));
            const nextEdges: WorkflowEdge[] = nextNodes.slice(0, -1).map((node, index) => {
              const nextNode = nextNodes[index + 1];
              return {
                from: node.id,
                to: nextNode.id,
                strategy: strategyByPair.get(`${node.id}->${nextNode.id}`) ?? 'WAIT_SUCCESS',
              };
            });
            setDesignerNodes(nextNodes);
            setDesignerEdges(nextEdges);
            setConnectingFromId(null);
            showToast('已更新节点执行顺序');
          }}
          onToggleEdgeStrategy={toggleEdgeStrategy}
        />
        </div>
      ) : null}

      <DeleteWorkflowModal
        open={deleteConfirmOpen}
        workflow={workflowToDelete}
        onClose={() => {
          setDeleteConfirmOpen(false);
          setWorkflowToDelete(null);
        }}
        onConfirm={handleConfirmDeleteWorkflow}
      />

      <NodeConfigModal
        atomicJobs={nodeModalJobs}
        jobKeyword={nodeJobKeyword}
        jobsLoading={nodeFlinkJobsQuery.isFetching}
        open={nodeConfigModalOpen}
        node={nodeToConfig}
        onClose={() => {
          setNodeConfigModalOpen(false);
          setNodeToConfig(null);
          setNodeJobKeyword('');
          setDebouncedNodeJobKeyword('');
        }}
        onJobSearchChange={setNodeJobKeyword}
        onNodeChange={setNodeToConfig as (node: WorkflowNode) => void}
        onSave={saveNodeConfig}
        saving={updateDefinitionMutation.isPending}
      />

      <HistoryVersionsModal
        open={historyModalOpen}
        workflow={selectedWorkflow}
        versions={selectedWorkflow ? workflowVersions[selectedWorkflow.id] ?? [] : []}
        onRollback={(snapshot) => {
          setPendingRollbackSnapshot(snapshot);
          setHistoryModalOpen(false);
        }}
        onClose={() => setHistoryModalOpen(false)}
      />

      <ConfirmModal
        confirmLabel="放弃修改"
        description="当前工作流编排存在未保存修改。离开后这些修改不会保留。"
        onClose={() => setPendingDesignerNavigation(null)}
        onConfirm={async () => {
          const destination = pendingDesignerNavigation;
          if (!destination) return;
          setPendingDesignerNavigation(null);
          if (destination.mode === 'workflows') {
            replaceSchedulerUrl('workflows');
            resetDesignerState();
            return;
          }
          await openWorkflowDesignerById(destination.workflowId);
        }}
        open={pendingDesignerNavigation !== null}
        title="放弃未保存修改"
        tone="danger"
      />

      <ConfirmModal
        confirmLabel="确认回滚并发布"
        description={pendingRollbackSnapshot ? (
          <div className="space-y-2">
            <p>确定回滚到历史版本「{pendingRollbackSnapshot.version}」吗？</p>
            <p>系统会恢复该版本的工作流配置、节点、依赖和变量，并发布为一个新的最新版本。</p>
          </div>
        ) : null}
        loading={rollbackVersionId !== null}
        onClose={() => {
          if (rollbackVersionId !== null) return;
          setPendingRollbackSnapshot(null);
          setHistoryModalOpen(true);
        }}
        onConfirm={async () => {
          if (!selectedWorkflow || !pendingRollbackSnapshot) return;
          const workflowId = selectedWorkflow.id;
          const restored = await handleRollbackVersion(pendingRollbackSnapshot);
          if (!restored) return;
          setPendingRollbackSnapshot(null);
          await openWorkflowDesignerById(workflowId, undefined, false);
        }}
        open={pendingRollbackSnapshot !== null}
        title="回滚工作流版本"
        tone="danger"
      />

      <SaveVersionModal
        open={saveRemarkModalOpen}
        versionRemark={versionRemark}
        onRemarkChange={setVersionRemark}
        onClose={() => setSaveRemarkModalOpen(false)}
        onConfirm={async () => {
          const published = await handleConfirmSaveVersion();
          if (published) setDraftChangedSincePublish(false);
        }}
      />

      <WorkflowConfigModal
        mode={workflowConfigMode}
        open={workflowConfigModalOpen}
        workflow={workflowToConfig}
        channelsList={channelsList}
        onWorkflowChange={setWorkflowToConfig}
        onClose={() => {
          setWorkflowConfigModalOpen(false);
          setWorkflowToConfig(null);
        }}
        onSave={() => void saveWorkflowConfig()}
      />

      <CreateWorkflowModal
        open={createModalOpen}
        name={newWorkflowName}
        description={newWorkflowDesc}
        onClose={setCreateModalOpen}
        onConfirm={handleConfirmCreateWorkflow}
        onNameChange={setNewWorkflowName}
        onDescriptionChange={setNewWorkflowDesc}
      />

      <SchedulerExecutionLogsModal
        open={executionLogsOpen}
        workflow={executionLogsWorkflow}
        executions={executionRows}
        selectedExecutionId={selectedExecutionId}
        logs={executionLogRows}
        nodes={executionNodeRows}
        loadingExecutions={executionLogsLoading}
        loadingDetails={executionDetailsLoading}
        detailsError={executionDetailsError}
        onClose={closeExecutionLogs}
        onRefresh={() => {
          if (executionLogsWorkflow) void openWorkflowExecutionLogs(executionLogsWorkflow, selectedExecutionId ?? undefined);
        }}
        onSelectExecution={(executionId) => {
          void loadExecutionDetails(executionId);
        }}
        workflowNodes={designerNodes}
        jobNamesById={Object.fromEntries(atomicJobs.map((job) => [job.id, job.name]))}
      />
    </main>
  );
}
