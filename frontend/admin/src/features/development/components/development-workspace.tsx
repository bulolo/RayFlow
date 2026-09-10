'use client';

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { PlayCircle } from 'lucide-react';
import {
  type JobResponse,
  type JobRequest,
  useCancelJob,
  useCreateJob,
  useDeleteJob,
  useExecuteFlinkSqlPreview,
  useForceCancelJob,
  useGetJob,
  useGetSystemDefaults,
  useListFlinkRuntimes,
  useListJobs,
  useMoveJobGroup,
  usePublishJob,
  useDebugJob,
  useStartJob,
  useTriggerFlinkSavepoint,
  useUpdateJobGroup,
  useUpdateJob,
  useRenameJob,
} from '@/shared/api';
import { ConfirmModal, Field, Modal, Tooltip } from '@/components/ui';
import { DevelopmentContextMenus } from '@/features/development/components/development-context-menus';
import { DevelopmentJobSidebar } from '@/features/development/components/development-job-sidebar';
import { DevelopmentMainContent } from '@/features/development/components/development-main-content';
import { DevelopmentModals } from '@/features/development/components/development-modals';
import { JobTransferModals } from '@/features/development/components/job-transfer-modals';
import { LeftPanelTabs, type LeftPanelTab } from '@/features/development/components/panel-rails';
import { VariablesPanel } from '@/features/development/components/variables-panel';
import { emptyJobForm, extractSqlSchema, formFromJob } from '@/features/development/lib/job-forms';
import { appendJobTabIds } from '@/features/development/lib/job-tabs';
import { buildSqlPreviewOutputText } from '@/features/development/lib/job-executions';
import { isRuntimeAvailableForExecutionMode } from '@/features/development/lib/execution-mode';
import { extractSqlPlaceholders } from '@/features/development/lib/variables';
import {
  buildGroupTree,
  normalizeGroupPath,
  normalizeJobs,
} from '@/features/development/lib/job-groups';
import { useDevelopmentDraftOutput } from '@/features/development/hooks/use-development-draft-output';
import { useDevelopmentJobActions } from '@/features/development/hooks/use-development-job-actions';
import { useDevelopmentJobGroups } from '@/features/development/hooks/use-development-job-groups';
import { useDevelopmentJobIndex } from '@/features/development/hooks/use-development-job-index';
import { useDevelopmentJobTransfer } from '@/features/development/hooks/use-development-job-transfer';
import { useDevelopmentLayoutState } from '@/features/development/hooks/use-development-layout-state';
import { useDevelopmentOpsState } from '@/features/development/hooks/use-development-ops-state';
import { useDevelopmentSqlPreview } from '@/features/development/hooks/use-development-sql-preview';
import { useDevelopmentSqlValidation } from '@/features/development/hooks/use-development-sql-validation';
import { useDevelopmentVariables } from '@/features/development/hooks/use-development-variables';
import { useJobAutoRefresh } from '@/features/development/hooks/use-job-auto-refresh';
import { useRuntimeIndex } from '@/features/development/hooks/use-runtime-index';
import type { DevelopmentViewMode } from '@/features/development/lib/view-mode';
import type { DevelopmentConfirmDialogState } from '@/features/development/types';
import { useAuthStore } from '@/stores/auth-store';
import { getErrorMessage } from '@/lib/error-message';
import {
  opsK8sStatusFilterLabel,
  opsK8sStatusFilters,
  opsModeFilterLabel,
  opsModeFilters,
  opsStatusFilterLabel,
  opsStatusFilters,
  opsStatusParam,
  opsTypeFilterLabel,
  opsTypeFilters,
} from '@/features/development/lib/ops-filters';
import type { ExtendedJob } from '@/types/extended';
import { toast } from 'sonner';

function normalizeDraftForCompare(draft: JobRequest) {
  return {
    ...draft,
    applicationImage: '',
  };
}

type DraftWorkspaceState = {
  baselineByJobId: Record<number, JobRequest>;
  cacheByJobId: Record<number, JobRequest>;
  current: JobRequest;
};

export function DevelopmentWorkspace({
  selectedJobId: controlledSelectedJobId,
  onSelectedJobChange,
  viewMode,
  onViewModeChange,
}: {
  onSelectedJobChange?: (jobId: number | null) => void;
  onViewModeChange: (mode: DevelopmentViewMode) => void;
  selectedJobId?: number | null;
  viewMode: DevelopmentViewMode;
}) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const [uncontrolledSelectedJobId, setUncontrolledSelectedJobId] = useState<number | null>(null);
  const selectedJobId = controlledSelectedJobId !== undefined ? controlledSelectedJobId : uncontrolledSelectedJobId;
  const [openJobIds, setOpenJobIds] = useState<number[]>([]);
  const [pendingCloseJobIds, setPendingCloseJobIds] = useState<number[]>([]);
  const [leftPanelTab, setLeftPanelTab] = useState<LeftPanelTab>('jobs');
  const [draftState, setDraftState] = useState<DraftWorkspaceState>({
    baselineByJobId: {},
    cacheByJobId: {},
    current: emptyJobForm(),
  });
  const draft = draftState.current;
  const deferredDraftState = useDeferredValue(draftState);
  const deferredDraft = deferredDraftState.current;
  const draftCacheByJobId = deferredDraftState.cacheByJobId;
  const draftBaselineByJobId = deferredDraftState.baselineByJobId;
  const previewDefaults = useGetSystemDefaults();
  const [previewConfigOpen, setPreviewConfigOpen] = useState<{ jobId: number | null | undefined } | null>(null);
  const previewDialogRequestRef = useRef(0);
  useEffect(() => {
    previewDialogRequestRef.current += 1;
    return () => { previewDialogRequestRef.current += 1; };
  }, [selectedJobId]);
  const [previewParallelism, setPreviewParallelism] = useState('1');
  const [previewTimeoutSeconds, setPreviewTimeoutSeconds] = useState('60');
  const validPreviewTimeout = /^\d+$/.test(previewTimeoutSeconds)
    && Number(previewTimeoutSeconds) >= 1 && Number(previewTimeoutSeconds) <= 1800;
  const batchPreview = draft.runtimeMode === 'BATCH';
  const validPreviewParallelism = /^\d+$/.test(previewParallelism)
    && Number(previewParallelism) >= 1 && Number(previewParallelism) <= 1024;
  const [previewTab, setPreviewTab] = useState<'result' | 'output'>('result');
  const [draftSource, setDraftSource] = useState<{ clusterId?: number; jobId: number | null } | null>(null);
  const [jobSearch, setJobSearch] = useState('');
  const [debouncedJobSearch, setDebouncedJobSearch] = useState('');
  const [analyzedSql, setAnalyzedSql] = useState('');
  const {
    debouncedOpsJobNameKeyword,
    debouncedOpsTagKeyword,
    handleOpsFilterChange,
    handleOpsK8sStatusFilterChange,
    handleOpsJobNameSearchChange,
    handleOpsTagSearchChange,
    handleOpsSelectionModeChange,
    handleOpsSortChange,
    handleOpsTypeFilterChange,
    handleOpsModeFilterChange,
    opsJobNameKeyword,
    opsK8sStatusFilter,
    opsPage,
    opsPageSize,
    opsSelectionMode,
    opsSortField,
    opsSortOrder,
    opsStatusFilter,
    opsTagKeyword,
    opsTypeFilter,
    opsModeFilter,
    selectedOpsJobIds,
    setOpsPage,
    setOpsPageSize,
    setOpsSelectionMode,
    setSelectedOpsJobIds,
  } = useDevelopmentOpsState();
  const [jobGroupOverrides, setJobGroupOverrides] = useState<Record<number, string>>({});
  const [confirmDialog, setConfirmDialog] = useState<DevelopmentConfirmDialogState | null>(null);
  const [renameJob, setRenameJob] = useState<ExtendedJob | null>(null);
  const [renameJobName, setRenameJobName] = useState('');

  const setSelectedJobId = useCallback((jobId: number | null) => {
    if (controlledSelectedJobId === undefined) {
      setUncontrolledSelectedJobId(jobId);
    }
    onSelectedJobChange?.(jobId);
  }, [controlledSelectedJobId, onSelectedJobChange]);

  const openJobTab = useCallback((jobId: number) => {
    setOpenJobIds((current) => appendJobTabIds(current, selectedJobId, jobId));
    setSelectedJobId(jobId);
  }, [selectedJobId, setSelectedJobId]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedJobSearch(jobSearch), 300);
    return () => window.clearTimeout(timer);
  }, [jobSearch]);

  useEffect(() => {
    const timer = window.setTimeout(() => setAnalyzedSql(draft.content ?? ''), 300);
    return () => window.clearTimeout(timer);
  }, [draft.content]);

  const clusters = useListFlinkRuntimes(undefined, { query: { enabled: hasToken } });
  const jobs = useDevelopmentJobIndex(hasToken && viewMode === 'develop');
  const searchedJobs = useDevelopmentJobIndex(
    hasToken && viewMode === 'develop' && Boolean(debouncedJobSearch.trim()),
    debouncedJobSearch,
  );
  const opsJobs = useListJobs(
    {
      isPager: 1,
      page: opsPage,
      size: opsPageSize,
      jobName: debouncedOpsJobNameKeyword.trim() || undefined,
      jobTags: debouncedOpsTagKeyword.trim() || undefined,
      status: opsStatusParam(opsStatusFilter),
      k8sStatus: opsK8sStatusFilter === 'all' ? undefined : opsK8sStatusFilter,
      jobType: opsTypeFilter === 'all' ? undefined : opsTypeFilter,
      runtimeMode: opsModeFilter === 'all' ? undefined : opsModeFilter,
      sort: opsSortField,
      order: opsSortOrder,
    },
    { query: { enabled: hasToken && viewMode === 'ops' } },
  );
  const refetchClusters = clusters.refetch;
  const refetchJobs = jobs.refetch;
  const refetchSearchedJobs = searchedJobs.refetch;
  const refetchOpsJobs = opsJobs.refetch;
  const createJob = useCreateJob();
  const updateJob = useUpdateJob();
  const renameJobMutation = useRenameJob();
  const updateJobGroup = useUpdateJobGroup();
  const moveJobGroup = useMoveJobGroup();
  const deleteJob = useDeleteJob();
  const cancelJob = useCancelJob();
  const forceCancelJob = useForceCancelJob();
  const startJob = useStartJob();
  const debugJob = useDebugJob();
  const publishJob = usePublishJob();
  const triggerSavepoint = useTriggerFlinkSavepoint();
  const previewSql = useExecuteFlinkSqlPreview();
  const {
    deletePending: deletingVariable,
    handleCreateVariable,
    handleDeleteVariable,
    handleUpdateVariable,
    isLoading: variablesLoading,
    variables: variableRows,
  } = useDevelopmentVariables();
  const {
    previewHeight,
    rightPanelTab,
    settingsCollapsed,
    settingsWidth,
    setPreviewHeight,
    setRightPanelTab,
    setSidebarCollapsed,
    sidebarCollapsed,
    sidebarWidth,
    startSettingsResize,
    startSidebarResize,
    startVerticalResize,
    toggleSettingsPanel,
    toggleSidebar,
  } = useDevelopmentLayoutState();

  const clusterList = useMemo(() => clusters.data?.list ?? [], [clusters.data]);
  const firstClusterId = clusterList.find((cluster) => (
    isRuntimeAvailableForExecutionMode(cluster, 'standalone')
  ))?.id;
  const baseJobs = useMemo(() => (hasToken ? (jobs.data ?? []) as ExtendedJob[] : []), [hasToken, jobs.data]);
  const currentJobs = useMemo(
    () => baseJobs.map((job) => {
      if (!job.id || !(job.id in jobGroupOverrides)) return job;
      const override = jobGroupOverrides[job.id];
      return (job.jobGroup ?? '') === override ? job : { ...job, jobGroup: override };
    }),
    [baseJobs, jobGroupOverrides],
  );

  const allGroupKeys = useMemo(
    () =>
      Array.from(
        new Set(
          currentJobs
            .map((job) => normalizeGroupPath(job.jobGroup))
            .filter(Boolean),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [currentJobs],
  );
  const selectedJobSummary = useMemo(
    () => currentJobs.find((job) => job.id === selectedJobId) ?? currentJobs[0] ?? null,
    [currentJobs, selectedJobId],
  );
  const selectedJobQuery = useGetJob(selectedJobSummary?.id ?? 0, {
    query: { enabled: hasToken && viewMode === 'develop' && Boolean(selectedJobSummary?.id) },
  });
  const selectedJob = useMemo(
    () => selectedJobQuery.data
      ? { ...selectedJobQuery.data, ...selectedJobSummary } as ExtendedJob
      : null,
    [selectedJobQuery.data, selectedJobSummary],
  );
  const currentJobIds = useMemo(
    () => new Set(currentJobs.map((job) => job.id).filter((id): id is number => Boolean(id))),
    [currentJobs],
  );
  const effectiveOpenJobIds = useMemo(() => {
    const validIds = openJobIds.filter((jobId) => currentJobIds.has(jobId));
    const selectedDevelopJobId = viewMode === 'develop' ? selectedJobSummary?.id : undefined;
    if (!selectedDevelopJobId || validIds.includes(selectedDevelopJobId)) {
      return validIds;
    }
    return [...validIds, selectedDevelopJobId];
  }, [currentJobIds, openJobIds, selectedJobSummary?.id, viewMode]);
  const openJobs = useMemo(
    () => effectiveOpenJobIds
      .map((jobId) => currentJobs.find((job) => job.id === jobId))
      .filter((job): job is JobResponse => Boolean(job)),
    [currentJobs, effectiveOpenJobIds],
  );
  const dirtyJobIds = useMemo(() => {
    const dirtyIds = new Set<number>();
    for (const job of openJobs) {
      if (!job.id) continue;
      const jobDraft = selectedJob?.id === job.id ? deferredDraft : draftCacheByJobId[job.id];
      const baseline = draftBaselineByJobId[job.id];
      if (jobDraft && baseline && JSON.stringify(normalizeDraftForCompare(jobDraft)) !== JSON.stringify(normalizeDraftForCompare(baseline))) {
        dirtyIds.add(job.id);
      }
    }
    return dirtyIds;
  }, [deferredDraft, draftBaselineByJobId, draftCacheByJobId, openJobs, selectedJob?.id]);
  const {
    outputLoading: previewOutputLoading,
    outputText: previewOutputText,
    reset: resetDraftOutput,
    runWithOutput,
  } = useDevelopmentDraftOutput({
    enabled: hasToken,
    selectedJob,
  });
  const filteredJobs = useMemo(() => {
    if (!debouncedJobSearch.trim()) return currentJobs;
    return ((searchedJobs.data ?? []) as ExtendedJob[]).map((job) => {
      if (!job.id || !(job.id in jobGroupOverrides)) return job;
      return { ...job, jobGroup: jobGroupOverrides[job.id] };
    });
  }, [currentJobs, debouncedJobSearch, jobGroupOverrides, searchedJobs.data]);
  const opsRows = useMemo(() => normalizeJobs(opsJobs.data), [opsJobs.data]);
  const refetchDevelopJobs = useCallback(async () => {
    await Promise.all([
      refetchJobs(),
      debouncedJobSearch.trim() ? refetchSearchedJobs() : Promise.resolve(),
    ]);
  }, [debouncedJobSearch, refetchJobs, refetchSearchedJobs]);
  const refetchActiveJobs = useCallback(async () => {
    if (viewMode === 'ops') {
      await refetchOpsJobs();
      return;
    }
    await refetchDevelopJobs();
  }, [refetchDevelopJobs, refetchOpsJobs, viewMode]);
  const refetchAllJobs = useCallback(async () => {
    await Promise.all([refetchDevelopJobs(), refetchOpsJobs()]);
  }, [refetchDevelopJobs, refetchOpsJobs]);
  const refetchActiveJobsAndClusters = useCallback(async () => {
    await Promise.all([
      viewMode === 'ops' ? refetchOpsJobs() : refetchDevelopJobs(),
      refetchClusters(),
    ]);
  }, [refetchClusters, refetchDevelopJobs, refetchOpsJobs, viewMode]);
  const selectedOpsJobs = useMemo(
    () => {
      const selectedIds = new Set(selectedOpsJobIds);
      return opsRows.filter((job) => job.id && selectedIds.has(job.id));
    },
    [opsRows, selectedOpsJobIds],
  );
  const opsTotal = opsJobs.data?.pagination?.total ?? opsRows.length;
  const resolvedOpsPageSize = opsJobs.data?.pagination?.size ?? opsPageSize;
  const opsPageCount = Math.max(1, Math.ceil(opsTotal / resolvedOpsPageSize));
  const opsFilterOptions = useMemo(
    () =>
      opsStatusFilters.map((filter) => ({
        key: filter,
        label: opsStatusFilterLabel(filter),
      })),
    [],
  );
  const opsTypeFilterOptions = useMemo(
    () =>
      opsTypeFilters.map((filter) => ({
        key: filter,
        label: opsTypeFilterLabel(filter),
      })),
    [],
  );
  const opsK8sStatusFilterOptions = useMemo(
    () => opsK8sStatusFilters.map((filter) => ({
      key: filter,
      label: opsK8sStatusFilterLabel(filter),
    })),
    [],
  );
  const opsModeFilterOptions = useMemo(
    () =>
      opsModeFilters.map((filter) => ({
        key: filter,
        label: opsModeFilterLabel(filter),
      })),
    [],
  );
  const {
    batchSavepointJobs,
    closeSavepointDialog,
    createOpen,
    handleBatchCancelJobs,
    handleBatchDeleteJobs,
    handleBatchRunJobs,
    handleCancel,
    handleCancelJob,
    handleForceCancelJob,
    handleCreate,
    deleteJobImmediately,
    handleDelete,
    handleEditJob,
    handleRun,
    handleRunJob,
    handleRunJobSubmit,
    handleStopJobSubmit,
    handlePublish,
    handleBatchPublishJobs,
    handlePublishJob,
    handleRecoverRuntimeJob,
    handleSave,
    handleTriggerSavepoint,
    newJob,
    openBatchSavepoint,
    openCreateJob,
    openJobSavepoint,
    operatingJobIds,
    runJob,
    runSavepointPath,
    runSavepoints,
    runSavepointsLoading,
    runSubmitting,
    savepointJob,
    savepointTarget,
    setCreateOpen,
    setNewJob,
    setSavepointTarget,
    setRunJob,
    setRunSavepointPath,
    setStopJobs,
    setStopWithSavepoint,
    stopJobs,
    stopWithSavepoint,
    submitPending,
    publishPending,
    triggerSavepointPending,
    updatePending,
  } = useDevelopmentJobActions({
    cancelJob,
    deleteJob,
    draft,
    jobsRefetch: refetchActiveJobs,
    onAfterDelete: (job) => {
      if (selectedJobId === job.id) {
        setSelectedJobId(null);
      }
    },
    selectedJob,
    selectedJobId,
    setConfirmDialog,
    setSelectedJobId,
    setSelectedOpsJobIds,
    forceCancelJob,
    startJob,
    debugJob,
    publishJob,
    createJob,
    triggerSavepoint,
    updateJob,
  });
  const {
    collapsedGroups,
    createGroupOpen,
    customGroups,
    dragOverGroupKey,
    dragOverRoot,
    draggingGroupKey,
    draggingJobId,
    editGroupName,
    editGroupOpen,
    editGroupParent,
    editingGroupPath,
    groupContextMenu,
    handleConfirmDialogOpenChange,
    handleConfirmSubmit,
    handleContextDelete,
    handleCreateGroup,
    handleCreateJobInGroup,
    handleCreateSubGroup,
    handleDeleteGroup,
    handleEditGroup,
    handleEditGroupOpenChange,
    handleGroupDrop,
    handleOpenEditGroup,
    handleRootDrop,
    jobContextMenu,
    newGroupName,
    newGroupParent,
    openCreateGroup,
    openGroupContextMenu,
    openJobContextMenu,
    setCreateGroupOpen,
    setDragOverGroupKey,
    setDragOverRoot,
    setDraggingGroupKey,
    setDraggingJobId,
    setEditGroupName,
    setEditGroupParent,
    setNewGroupName,
    setNewGroupParent,
    setJobContextMenu,
    toggleGroup,
  } = useDevelopmentJobGroups({
    confirmDialog,
    currentJobs,
    groupKeys: allGroupKeys,
    jobsRefetch: refetchActiveJobs,
    deleteJobImmediately,
    onDeleteJob: handleDelete,
    onOpenCreateJob: openCreateJob,
    selectedJobId,
    setConfirmDialog,
    setJobGroupOverrides,
    setSelectedJobId,
    updateJobGroup,
    moveJobGroup,
  });
  const jobGroups = useMemo(() => {
    const groupNames = new Set<string>(customGroups);
    const groups = new Map<string, ExtendedJob[]>();
    for (const job of filteredJobs) {
      const key = normalizeGroupPath(job.jobGroup);
      if (!key) continue;
      groupNames.add(key);
      groups.set(key, [...(groups.get(key) ?? []), job]);
    }
    return Array.from(groupNames)
      .sort((a, b) => a.localeCompare(b))
      .map((key) => ({ key, label: key, rows: groups.get(key) ?? [] }));
  }, [customGroups, filteredJobs]);
  const groupOptions = useMemo(() => jobGroups.map((group) => group.key), [jobGroups]);
  const jobTransfer = useDevelopmentJobTransfer({
    clusterList,
    jobsRefetch: refetchActiveJobs,
    setSelectedJobId,
  });
  const groupTree = useMemo(() => buildGroupTree(jobGroups), [jobGroups]);
  const ungroupedJobs = useMemo(
    () => filteredJobs.filter((job) => !normalizeGroupPath(job.jobGroup)),
    [filteredJobs],
  );
  const { clusterNameById, clusterAddressById } = useRuntimeIndex(clusterList);
  const saving = submitPending || updatePending;
  const isRunning = selectedJob?.status === 'RUNNING';
  const isSql = draft.jobType === 'SQL';
  const hasJobs = currentJobs.length > 0;
  const jobsInitialLoading = hasToken && !jobs.data && (jobs.isLoading || jobs.isFetching);
  const jobsSearchLoading = Boolean(debouncedJobSearch.trim())
    && !searchedJobs.data
    && (searchedJobs.isLoading || searchedJobs.isFetching);
  const clustersInitialLoading = hasToken && !clusters.data && (clusters.isLoading || clusters.isFetching);
  const developInitialLoading = viewMode === 'develop' && (jobsInitialLoading || clustersInitialLoading);
  const developRefreshing = !developInitialLoading && (jobs.isFetching || searchedJobs.isFetching || clusters.isFetching);
  const opsInitialLoading = viewMode === 'ops' && !opsJobs.data && (opsJobs.isLoading || opsJobs.isFetching) && !opsJobNameKeyword && !opsTagKeyword;
  const opsRefreshing = viewMode === 'ops' && !opsInitialLoading && opsJobs.isFetching;
  const {
    activePreviewJobIds,
    handlePreview,
    previewData,
    previewLoading,
    previewRunning,
    setPreviewData,
    stopPreview,
    stopPreviewsForContexts,
  } = useDevelopmentSqlPreview({
    contextKey: selectedJobId,
    draft,
    previewSql,
    setPreviewHeight,
  });
  const hasPreviewOutput = previewLoading || previewRunning || previewData !== null;
  const sqlPreviewOutputText = useMemo(
    () => buildSqlPreviewOutputText(previewData, previewLoading, previewRunning),
    [previewData, previewLoading, previewRunning],
  );

  const setDraftAndCache = useCallback((nextDraft: JobRequest | ((current: JobRequest) => JobRequest)) => {
    setDraftState((state) => {
      const resolved = typeof nextDraft === 'function' ? nextDraft(state.current) : nextDraft;
      return {
        baselineByJobId: state.baselineByJobId,
        cacheByJobId: draftSource?.jobId
          ? { ...state.cacheByJobId, [draftSource.jobId]: resolved }
          : state.cacheByJobId,
        current: resolved,
      };
    });
  }, [draftSource]);

  const markDraftSaved = useCallback((jobId: number, savedDraft: JobRequest) => {
    setDraftState((state) => ({
      ...state,
      baselineByJobId: { ...state.baselineByJobId, [jobId]: savedDraft },
      cacheByJobId: { ...state.cacheByJobId, [jobId]: savedDraft },
      current: draftSource?.jobId === jobId ? savedDraft : state.current,
    }));
  }, [draftSource?.jobId]);

  const {
    handleDraftChange,
    handleFormatSql,
    handleValidateSql,
    resetSqlValidation,
    setSqlCheckOutputText,
    sqlCheckLoading,
    sqlCheckOutputText,
    sqlValidationDiagnostic,
    validatingSql,
  } = useDevelopmentSqlValidation({
    draft,
    isSql,
    previewHeight,
    setDraft: setDraftAndCache,
    setPreviewHeight,
    setPreviewTab,
  });

  useJobAutoRefresh(viewMode === 'ops' ? opsRows : baseJobs, refetchDevelopJobs, refetchOpsJobs, viewMode);

  const closeJobTabsImmediately = useCallback(async (jobIds: number[]) => {
    if (effectiveOpenJobIds.length <= 1) return;
    const closeIdSet = new Set(jobIds);
    const firstClosedIndex = effectiveOpenJobIds.findIndex((id) => closeIdSet.has(id));
    if (firstClosedIndex === -1) return;
    const next = effectiveOpenJobIds.filter((id) => !closeIdSet.has(id));
    if (next.length === 0) return;
    if (!await stopPreviewsForContexts(jobIds)) return;
    setDraftState((state) => ({
      ...state,
      baselineByJobId: Object.fromEntries(Object.entries(state.baselineByJobId).filter(([id]) => !closeIdSet.has(Number(id)))),
      cacheByJobId: Object.fromEntries(Object.entries(state.cacheByJobId).filter(([id]) => !closeIdSet.has(Number(id)))),
    }));
    setOpenJobIds(next);
    if (selectedJobSummary?.id && closeIdSet.has(selectedJobSummary.id)) {
      const fallbackIndex = Math.min(firstClosedIndex, next.length - 1);
      setSelectedJobId(next[fallbackIndex] ?? null);
    }
  }, [effectiveOpenJobIds, selectedJobSummary, setSelectedJobId, stopPreviewsForContexts]);

  const handleCloseJobTabs = useCallback((jobIds: number[]) => {
    const targetIds = Array.from(new Set(jobIds)).filter((jobId) => effectiveOpenJobIds.includes(jobId));
    if (!targetIds.length) return;
    if (targetIds.some((jobId) => dirtyJobIds.has(jobId))) {
      setPendingCloseJobIds(targetIds);
      return;
    }
    void closeJobTabsImmediately(targetIds);
  }, [closeJobTabsImmediately, dirtyJobIds, effectiveOpenJobIds]);

  const handleCloseJobTab = useCallback((jobId: number) => {
    handleCloseJobTabs([jobId]);
  }, [handleCloseJobTabs]);

  useEffect(() => {
    const nextJobId = selectedJob?.id ?? null;
    if (
      draftSource &&
      draftSource.clusterId === firstClusterId &&
      draftSource.jobId === nextJobId
    ) {
      return;
    }
    const selectedJobChanged = draftSource !== null && draftSource.jobId !== nextJobId;
    const timer = window.setTimeout(() => {
      setDraftSource({ clusterId: firstClusterId, jobId: nextJobId });
      setDraftState((state) => ({
        ...state,
        baselineByJobId: nextJobId
          ? { ...state.baselineByJobId, [nextJobId]: formFromJob(selectedJob, firstClusterId) }
          : state.baselineByJobId,
        current: (nextJobId ? state.cacheByJobId[nextJobId] : undefined) ?? formFromJob(selectedJob, firstClusterId),
      }));
      if (selectedJobChanged) {
        resetDraftOutput();
      }
      resetSqlValidation();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [draftSource, firstClusterId, resetDraftOutput, resetSqlValidation, selectedJob]);

  const sqlPlaceholders = useMemo(() => extractSqlPlaceholders(analyzedSql), [analyzedSql]);
  const unresolvedSqlPlaceholders = useMemo(() => {
    const defined = new Set(variableRows.map((item) => item.variableName).filter(Boolean));
    return sqlPlaceholders.filter((name) => !defined.has(name));
  }, [sqlPlaceholders, variableRows]);
  const sqlSchema = useMemo(() => extractSqlSchema(analyzedSql), [analyzedSql]);

  async function handleRefreshJobs() {
    try {
      await refetchActiveJobsAndClusters();
    } catch (error) {
      toast.error(getErrorMessage(error, '刷新失败'));
    }
  }

  async function handleUpdateJobTags(job: JobResponse, tags: string) {
    if (!job.id) return;
    try {
      await updateJob.mutateAsync({
        id: job.id,
        data: {
          ...formFromJob(job, firstClusterId),
          jobTags: tags,
          alertChannelId: job.alertChannelId,
          alertRule: job.alertRule ?? 'FAILED',
        },
      });
      if (job.id === selectedJobId) {
        markDraftSaved(job.id, { ...draft, jobTags: tags });
      }
      await refetchActiveJobs();
      toast.success(tags ? '标签已更新' : '标签已清空');
    } catch (error) {
      toast.error(getErrorMessage(error, '标签更新失败'));
      throw error;
    }
  }

  async function handleRenameJob() {
    const jobId = renameJob?.id;
    const currentName = renameJob?.jobName?.trim();
    const nextName = renameJobName.trim();
    if (!jobId || !nextName) return;
    if (nextName === currentName) {
      setRenameJob(null);
      return;
    }
    try {
      await renameJobMutation.mutateAsync({
        id: jobId,
        data: { jobName: nextName },
      });
      setDraftState((state) => ({
        baselineByJobId: state.baselineByJobId[jobId]
          ? { ...state.baselineByJobId, [jobId]: { ...state.baselineByJobId[jobId], jobName: nextName } }
          : state.baselineByJobId,
        cacheByJobId: state.cacheByJobId[jobId]
          ? { ...state.cacheByJobId, [jobId]: { ...state.cacheByJobId[jobId], jobName: nextName } }
          : state.cacheByJobId,
        current: draftSource?.jobId === jobId ? { ...state.current, jobName: nextName } : state.current,
      }));
      await refetchActiveJobs();
      setRenameJob(null);
      toast.success(`作业已重命名为「${nextName}」`);
    } catch (error) {
      toast.error(getErrorMessage(error, '重命名作业失败'));
    }
  }

  async function handleSaveCurrentJob() {
    const saved = await handleSave();
    if (saved && selectedJob?.id) {
      markDraftSaved(selectedJob.id, draft);
    }
  }

  return (
    <>
      <div className="flex min-h-[420px] flex-col items-center justify-center rounded-lg border border-dashed border-border-subtle bg-white px-6 py-12 text-center shadow-card lg:hidden">
        <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <PlayCircle className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-base font-bold text-slate-900">开发运维工作台需要更宽的屏幕</h2>
        <p className="mt-2 max-w-sm text-sm font-medium leading-6 text-muted-foreground">
          SQL 编辑器、作业树、运行配置和运维表格需要桌面布局。请在平板横屏或桌面浏览器中使用完整工作台。
        </p>
      </div>
      <div className="hidden h-[calc(100vh-112px)] min-h-[720px] overflow-hidden rounded-lg border border-border-subtle bg-white shadow-card lg:flex">
        <aside
          className="flex shrink-0 bg-zinc-50/60"
          style={{ width: sidebarCollapsed || viewMode === 'ops' ? 56 : sidebarWidth + 56 }}
        >
          <LeftPanelTabs
            activeTab={leftPanelTab}
            collapsed={sidebarCollapsed}
            onChange={(tab) => {
              setLeftPanelTab(tab);
              if (sidebarCollapsed) {
                setSidebarCollapsed(false);
              }
            }}
            onOpsSelectionModeChange={handleOpsSelectionModeChange}
            onModeChange={(mode) => {
              setOpsSelectionMode(false);
              setSelectedOpsJobIds([]);
              onViewModeChange(mode);
            }}
            onCreateJob={() => openCreateJob()}
            onRefresh={() => void handleRefreshJobs()}
            onToggle={toggleSidebar}
            opsSelectionMode={opsSelectionMode}
            refreshing={viewMode === 'ops' ? opsInitialLoading || opsRefreshing : developInitialLoading || developRefreshing}
            viewMode={viewMode}
          />
            {!sidebarCollapsed && viewMode === 'develop' && leftPanelTab === 'jobs' && (
              <DevelopmentJobSidebar
                collapsedGroups={collapsedGroups}
                dragOverGroupKey={dragOverGroupKey}
                dragOverRoot={dragOverRoot}
                draggingGroupKey={draggingGroupKey}
                draggingJobId={draggingJobId}
                groupTree={groupTree}
                isRefreshing={developRefreshing}
                jobSearch={jobSearch}
                loading={developInitialLoading || jobsSearchLoading}
                onCreateGroup={() => openCreateGroup()}
                onCreateJob={() => openCreateJob()}
                onDragLeaveGroup={(groupKey) => {
                  setDragOverGroupKey((prev) => (prev === groupKey ? null : prev));
                }}
                onDragOverGroup={(groupKey) => {
                  if (draggingJobId || draggingGroupKey) setDragOverGroupKey(groupKey);
                }}
                onDragStartGroup={(event, groupKey) => {
                  setDraggingGroupKey(groupKey);
                  setDraggingJobId(null);
                  setDragOverGroupKey(null);
                  setDragOverRoot(false);
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData('application/x-rayflow-group', groupKey);
                }}
                onDropGroup={handleGroupDrop}
                onDropRoot={handleRootDrop}
                onGroupContextMenu={openGroupContextMenu}
                onJobContextMenu={openJobContextMenu}
                onJobSearchChange={setJobSearch}
                onImportJobs={jobTransfer.openImport}
                onRefresh={() => void handleRefreshJobs()}
                onRootDragOver={() => {
                  if (draggingJobId || draggingGroupKey) {
                    setDragOverGroupKey(null);
                    setDragOverRoot(true);
                  }
                }}
                onRootDragLeave={(event) => {
                  event.stopPropagation();
                  const related = event.relatedTarget as Node | null;
                  if (!related || !event.currentTarget.contains(related)) {
                    setDragOverRoot(false);
                  }
                }}
                onSelectJob={(job) => job.id && openJobTab(job.id)}
                onToggleGroup={toggleGroup}
                selectedJobId={selectedJobSummary?.id}
                setDraggingGroupKey={setDraggingGroupKey}
                setDraggingJobId={setDraggingJobId}
                setDragOverGroupKey={setDragOverGroupKey}
                setDragOverRoot={setDragOverRoot}
                ungroupedJobs={ungroupedJobs}
              />
            )}
          {!sidebarCollapsed && viewMode === 'develop' && leftPanelTab === 'variables' && (
            <div className="flex min-w-0 flex-1 flex-col">
              <VariablesPanel
                currentPlaceholders={sqlPlaceholders}
                deleting={deletingVariable}
                isLoading={variablesLoading}
                onCreate={handleCreateVariable}
                onDelete={handleDeleteVariable}
                onUpdate={handleUpdateVariable}
                variables={variableRows}
              />
            </div>
          )}
        </aside>
        {!sidebarCollapsed && viewMode === 'develop' && (
          <Tooltip content="拖动调整作业导航宽度" side="right" className="w-2 shrink-0 self-stretch">
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整作业导航宽度"
              onMouseDown={startSidebarResize}
              className="h-full w-full cursor-col-resize bg-zinc-100 transition hover:bg-primary/20"
            />
          </Tooltip>
        )}

        <DevelopmentMainContent
          cancelDisabled={cancelJob.isPending}
          clusterAddressById={clusterAddressById}
          clusterList={clusterList}
          clusterNameById={clusterNameById}
          draft={draft}
          dirtyJobIds={dirtyJobIds}
          groupOptions={groupOptions}
          hasJobs={hasJobs}
          initialLoading={developInitialLoading}
          isRunning={isRunning}
          isSql={isSql}
          jobDescription={draft.description || selectedJob?.description || ''}
          openJobs={openJobs}
          onCancel={handleCancel}
          onCancelJob={handleCancelJob}
          onChangeDraft={handleDraftChange}
          onClearPreview={() => setPreviewData(null)}
          onCollapsePreview={() => setPreviewHeight(36)}
          onCreateGroup={() => openCreateGroup()}
          onCreateJob={() => openCreateJob()}
          onCopyJob={jobTransfer.openCopy}
          onDeleteJob={handleDelete}
          onEditJob={(job) => handleEditJob(job, onViewModeChange)}
          onForceCancelJob={handleForceCancelJob}
          onExpandPreview={() => setPreviewHeight(224)}
          onFormatSql={handleFormatSql}
          onJobNameKeywordChange={handleOpsJobNameSearchChange}
          onTagKeywordChange={handleOpsTagSearchChange}
          onUpdateJobTags={handleUpdateJobTags}
          onOpsBatchCancel={handleBatchCancelJobs}
          onOpsBatchDelete={handleBatchDeleteJobs}
          onOpsBatchExport={(rows) => void jobTransfer.exportJobs(rows)}
          onOpsBatchPublish={handleBatchPublishJobs}
          onOpsBatchRun={handleBatchRunJobs}
          onOpsBatchSavepoint={openBatchSavepoint}
          onOpsPageChange={(nextPage) => {
            setSelectedOpsJobIds([]);
            setOpsPage(nextPage);
          }}
          onOpsPageSizeChange={(nextSize) => {
            setSelectedOpsJobIds([]);
            setOpsPage(1);
            setOpsPageSize(nextSize);
          }}
          onOpsPublish={handlePublishJob}
          onOpsRecoverRuntime={handleRecoverRuntimeJob}
          onOpsSavepoint={openJobSavepoint}
          onOpsSortChange={handleOpsSortChange}
          onOpsStatusFilterChange={handleOpsFilterChange}
          onOpsTypeFilterChange={handleOpsTypeFilterChange}
          onOpsModeFilterChange={handleOpsModeFilterChange}
          onPreview={async () => {
            const dialogRequest = ++previewDialogRequestRef.current;
            const result = await previewDefaults.refetch();
            if (dialogRequest !== previewDialogRequestRef.current) return;
            if (result.isError) {
              toast.error('读取预览默认设置失败，请重试');
              return;
            }
            setPreviewParallelism(String(result.data?.previewParallelism ?? 1));
            setPreviewTimeoutSeconds(String(result.data?.previewTimeoutSeconds ?? 60));
            setPreviewConfigOpen({ jobId: selectedJobId });
          }}
          onPreviewResizeStart={startVerticalResize}
          onRun={async () => {
            setSqlCheckOutputText('');
            if (!await stopPreview()) return;
            setPreviewData(null);
            setPreviewTab('output');
            if (previewHeight < 140) setPreviewHeight(224);
            await runWithOutput(handleRun);
          }}
          onRunJob={handleRunJob}
          onPublish={handlePublish}
          onSave={handleSaveCurrentJob}
          onCloseJobTab={handleCloseJobTab}
          onCloseJobTabs={handleCloseJobTabs}
          onSelectJobTab={openJobTab}
          onValidateSql={handleValidateSql}
          onVersionsChanged={async () => {
            await refetchAllJobs();
          }}
          onSelectedOpsJobIdsChange={setSelectedOpsJobIds}
          onSelectionModeChange={handleOpsSelectionModeChange}
          onSettingsResizeStart={startSettingsResize}
          onToggleSettings={toggleSettingsPanel}
          onTriggerSavepoint={() => selectedJob && openJobSavepoint(selectedJob)}
          operatingJobIds={operatingJobIds}
          publishPending={publishPending}
          opsJobs={opsRows}
          opsJobNameKeyword={opsJobNameKeyword}
          opsTagKeyword={opsTagKeyword}
          opsLoading={opsInitialLoading || opsRefreshing}
          opsPage={opsPage}
          opsPageCount={opsPageCount}
          opsPageSize={opsPageSize}
          opsSelectionMode={opsSelectionMode}
          opsSortField={opsSortField}
          opsSortOrder={opsSortOrder}
          opsStatusFilterOptions={opsFilterOptions}
          opsStatusFilterValue={opsStatusFilter}
          opsK8sStatusFilterOptions={opsK8sStatusFilterOptions}
          opsK8sStatusFilterValue={opsK8sStatusFilter}
          onK8sStatusFilterChange={handleOpsK8sStatusFilterChange}
          opsTotal={opsTotal}
          opsTypeFilterOptions={opsTypeFilterOptions}
          opsTypeFilterValue={opsTypeFilter}
          opsModeFilterOptions={opsModeFilterOptions}
          opsModeFilterValue={opsModeFilter}
          previewData={previewData}
          activePreviewJobIds={activePreviewJobIds}
          previewHeight={previewHeight}
          previewLoading={previewLoading}
          previewRunning={previewRunning}
          onStopPreview={() => void stopPreview()}
          previewOutputLoading={sqlCheckLoading || validatingSql || (!hasPreviewOutput && !sqlCheckOutputText && previewOutputLoading)}
          previewOutputText={sqlCheckOutputText || (hasPreviewOutput ? sqlPreviewOutputText : previewOutputText)}
          previewTab={previewTab}
          rightPanelTab={rightPanelTab}
          saveDisabled={!selectedJob || saving}
          saving={saving}
          selectedJob={selectedJob}
          selectedJobId={selectedJobSummary?.id}
          selectedOpsJobIds={selectedOpsJobIds}
          selectedOpsJobs={selectedOpsJobs}
          setPreviewTab={setPreviewTab}
          setRightPanelTab={setRightPanelTab}
          settingsCollapsed={settingsCollapsed}
          settingsWidth={settingsWidth}
          sqlPlaceholders={sqlPlaceholders}
          sqlSchema={sqlSchema}
          sqlValidationDiagnostic={sqlValidationDiagnostic}
          status={selectedJob?.status}
          unresolvedSqlPlaceholders={unresolvedSqlPlaceholders}
          validatingSql={validatingSql}
          viewMode={viewMode}
        />
      </div>

      <DevelopmentContextMenus
        groupContextMenu={groupContextMenu}
        jobContextMenu={jobContextMenu}
        onContextDelete={handleContextDelete}
        onCopyJob={() => {
          if (!jobContextMenu) return;
          const job = jobContextMenu.job;
          setJobContextMenu(null);
          jobTransfer.openCopy(job);
        }}
        onExportJob={() => {
          if (!jobContextMenu) return;
          const job = jobContextMenu.job;
          setJobContextMenu(null);
          void jobTransfer.exportJobs([job]);
        }}
        onRenameJob={() => {
          if (!jobContextMenu) return;
          setRenameJob(jobContextMenu.job);
          setRenameJobName(jobContextMenu.job.jobName ?? '');
          setJobContextMenu(null);
        }}
        onCreateJobInGroup={handleCreateJobInGroup}
        onCreateSubGroup={handleCreateSubGroup}
        onDeleteGroup={handleDeleteGroup}
        onOpenEditGroup={handleOpenEditGroup}
      />

      <JobTransferModals
        clusterList={jobTransfer.clusterList}
        copyDraft={jobTransfer.copyDraft}
        copyOpen={jobTransfer.copyOpen}
        copyPending={jobTransfer.copyPending}
        copySource={jobTransfer.copySource}
        importError={jobTransfer.importError}
        importFileName={jobTransfer.importFileName}
        importSourceDocument={jobTransfer.importSourceDocument}
        importGroupMode={jobTransfer.importGroupMode}
        groupOptions={groupOptions}
        importOpen={jobTransfer.importOpen}
        importPending={jobTransfer.importPending}
        importAlertMappings={jobTransfer.importAlertMappings}
        importAlertNames={jobTransfer.importAlertNames}
        importRuntimeMappings={jobTransfer.importRuntimeMappings}
        importRuntimeNames={jobTransfer.importRuntimeNames}
        importTargetGroup={jobTransfer.importTargetGroup}
        importValidation={jobTransfer.importValidation}
        notificationChannels={jobTransfer.alertChannels}
        onCopyDraftChange={jobTransfer.setCopyDraft}
        onCopyOpenChange={jobTransfer.setCopyOpen}
        onCopySubmit={jobTransfer.submitCopy}
        onImportFile={jobTransfer.selectImportFile}
        onImportGroupModeChange={jobTransfer.setImportGroupMode}
        onImportAlertMappingChange={jobTransfer.setImportAlertMapping}
        onImportOpenChange={jobTransfer.setImportOpen}
        onImportRuntimeMappingChange={jobTransfer.setImportRuntimeMapping}
        onImportSubmit={jobTransfer.submitImport}
        onImportTargetGroupChange={jobTransfer.setImportTargetGroup}
        validateImportPending={jobTransfer.validateImportPending}
      />

      <ConfirmModal
        confirmLabel="放弃修改并关闭"
        description={pendingCloseJobIds.length > 1 ? '要关闭的 tab 中有未保存修改，关闭后这些修改不会保留。' : '当前 tab 有未保存修改，关闭后这些修改不会保留。'}
        onClose={() => setPendingCloseJobIds([])}
        onConfirm={async () => {
          if (pendingCloseJobIds.length > 0) {
            await closeJobTabsImmediately(pendingCloseJobIds);
          }
          setPendingCloseJobIds([]);
        }}
        open={pendingCloseJobIds.length > 0}
        title="关闭未保存作业"
        tone="danger"
      />

      <Modal
        open={previewConfigOpen !== null && previewConfigOpen.jobId === selectedJobId}
        onOpenChange={(open) => { if (!open) setPreviewConfigOpen(null); }}
        title="调试预览"
        size="sm"
        submitLabel="开始预览"
        submitDisabled={!validPreviewParallelism || (batchPreview && !validPreviewTimeout)}
        onSubmit={() => {
          if (!validPreviewParallelism || (batchPreview && !validPreviewTimeout)) return;
          setPreviewConfigOpen(null);
          setSqlCheckOutputText('');
          resetDraftOutput();
          setPreviewTab('result');
          void handlePreview(previewHeight, Number(previewParallelism),
            batchPreview ? Number(previewTimeoutSeconds) : undefined);
        }}
      >
        <Field
          label="预览并行度"
          type="number"
          min={1}
          max={1024}
          step={1}
          value={previewParallelism}
          onChange={(event) => setPreviewParallelism(event.target.value)}
          error={validPreviewParallelism ? undefined : '请输入 1～1024 的整数'}
          autoFocus
        />
        {batchPreview && (
          <div className="mt-4">
            <Field
              label="预览超时（秒）"
              type="number"
              min={1}
              max={1800}
              step={1}
              value={previewTimeoutSeconds}
              onChange={(event) => setPreviewTimeoutSeconds(event.target.value)}
              error={validPreviewTimeout ? undefined : '请输入 1～1800 的整数'}
              hint="等待结果的最长时间，超时后自动取消预览。"
            />
          </div>
        )}
      </Modal>

      <DevelopmentModals
        batchSavepointJobs={batchSavepointJobs}
        cancelDeletePending={cancelJob.isPending}
        clusterList={clusterList}
        confirmDialog={confirmDialog}
        createGroupOpen={createGroupOpen}
        createOpen={createOpen}
        deletePending={deleteJob.isPending}
        editGroupName={editGroupName}
        editGroupOpen={editGroupOpen}
        editGroupParent={editGroupParent}
        editingGroupPath={editingGroupPath}
        groupOptions={groupOptions}
        newGroupName={newGroupName}
        newGroupParent={newGroupParent}
        newJob={newJob}
        renameJobName={renameJobName}
        renameJobOpen={Boolean(renameJob)}
        onConfirmDialogOpenChange={handleConfirmDialogOpenChange}
        onConfirmDialogSubmit={handleConfirmSubmit}
        onCreateGroup={handleCreateGroup}
        onCreateJob={handleCreate}
        onEditGroup={handleEditGroup}
        onEditGroupNameChange={setEditGroupName}
        onEditGroupOpenChange={handleEditGroupOpenChange}
        onEditGroupParentChange={setEditGroupParent}
        onNewGroupNameChange={setNewGroupName}
        onNewGroupOpenChange={setCreateGroupOpen}
        onNewGroupParentChange={setNewGroupParent}
        onNewJobChange={setNewJob}
        onNewJobOpenChange={setCreateOpen}
        onRenameJobNameChange={setRenameJobName}
        onRenameJobOpenChange={(open) => {
          if (!open && !renameJobMutation.isPending) setRenameJob(null);
        }}
        onRenameJobSubmit={() => void handleRenameJob()}
        onSavepointOpenChange={(open) => {
          if (!open) {
            closeSavepointDialog();
          }
        }}
        onSavepointSubmit={handleTriggerSavepoint}
        onSavepointTargetChange={setSavepointTarget}
        onRunJobOpenChange={(open) => {
          if (!open) setRunJob(null);
        }}
        onRunJobSubmit={handleRunJobSubmit}
        onRunSavepointPathChange={setRunSavepointPath}
        onStopJobOpenChange={(open) => {
          if (!open) setStopJobs([]);
        }}
        onStopJobSubmit={handleStopJobSubmit}
        onStopWithSavepointChange={setStopWithSavepoint}
        runJob={runJob}
        runSavepointPath={runSavepointPath}
        runSavepoints={runSavepoints}
        runSavepointsLoading={runSavepointsLoading}
        runSubmitting={runSubmitting}
        savepointJob={savepointJob}
        savepointTarget={savepointTarget}
        stopJobs={stopJobs}
        stopWithSavepoint={stopWithSavepoint}
        submitPending={submitPending}
        triggerSavepointPending={triggerSavepointPending}
        updatePending={updatePending || renameJobMutation.isPending}
      />
    </>
  );
}
