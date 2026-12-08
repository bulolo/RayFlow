'use client';

import { useWorkspaceFlinkRuntimes } from '@/shared/api/use-workspace-flink-runtimes';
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
import { isRuntimeAvailableForExecutionMode } from '@/features/development/lib/execution-mode';
import { buildSqlPreviewOutputText } from '@/features/development/lib/job-executions';
import { emptyJobForm, extractSqlSchema, formFromJob } from '@/features/development/lib/job-forms';
import { buildGroupTree, normalizeGroupPath, normalizeJobs } from '@/features/development/lib/job-groups';
import { appendJobTabIds } from '@/features/development/lib/job-tabs';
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
import { extractSqlPlaceholders } from '@/features/development/lib/variables';
import { jobNameError } from '@/features/development/lib/job-name';
import type { DevelopmentLeftPanelTab, DevelopmentViewMode } from '@/features/development/lib/view-mode';
import type { DevelopmentConfirmDialogState } from '@/features/development/types';
import { getErrorMessage } from '@/lib/error-message';
import {
  useCancelJob,
  useCreateJob,
  useDebugJob,
  useDeleteJob,
  useExecuteFlinkSqlPreview,
  useForceCancelJob,
  useGetJob,
  useGetSystemDefaults,
  useListJobs,
  useMoveJobGroup,
  usePublishJob,
  useRenameJob,
  useStartJob,
  useTriggerFlinkSavepoint,
  useUpdateJob,
  useUpdateJobGroup,
  type JobRequest,
  type JobResponse,
} from '@/shared/api';
import { useAuthStore } from '@/stores/auth-store';
import { useTenantStore } from '@/stores/tenant-store';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/lib/toast';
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

const OPEN_JOB_TABS_STORAGE_PREFIX = 'rayflow_development_open_tabs:';

function readOpenJobIds(tenantSlug: string | null) {
  if (typeof window === 'undefined') return [];
  try {
    const stored = JSON.parse(window.localStorage.getItem(`${OPEN_JOB_TABS_STORAGE_PREFIX}${tenantSlug || 'default'}`) || '[]');
    return Array.isArray(stored)
      ? Array.from(new Set(
          stored.filter((value): value is number => Number.isSafeInteger(value) && value > 0),
        ))
      : [];
  } catch {
    return [];
  }
}

export function useDevelopmentWorkspaceController({
  selectedJobId: controlledSelectedJobId,
  onSelectedJobChange,
  leftPanelTab: controlledLeftPanelTab,
  onLeftPanelTabChange,
  viewMode,
  onViewModeChange,
}: {
  leftPanelTab?: DevelopmentLeftPanelTab;
  onLeftPanelTabChange?: (tab: DevelopmentLeftPanelTab) => void;
  onSelectedJobChange?: (jobId: number | null) => void;
  onViewModeChange: (mode: DevelopmentViewMode) => void;
  selectedJobId?: number | null;
  viewMode: DevelopmentViewMode;
}) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const [uncontrolledSelectedJobId, setUncontrolledSelectedJobId] = useState<number | null>(null);
  const selectedJobId =
    controlledSelectedJobId !== undefined ? controlledSelectedJobId : uncontrolledSelectedJobId;
  const [openJobIds, setOpenJobIds] = useState<number[]>(() => readOpenJobIds(tenantSlug));
  const [pendingCloseJobIds, setPendingCloseJobIds] = useState<number[]>([]);
  const [uncontrolledLeftPanelTab, setUncontrolledLeftPanelTab] = useState<DevelopmentLeftPanelTab>('jobs');
  const leftPanelTab = controlledLeftPanelTab ?? uncontrolledLeftPanelTab;
  const setLeftPanelTab = useCallback((tab: DevelopmentLeftPanelTab) => {
    if (controlledLeftPanelTab === undefined) setUncontrolledLeftPanelTab(tab);
    onLeftPanelTabChange?.(tab);
  }, [controlledLeftPanelTab, onLeftPanelTabChange]);
  const [draftState, setDraftState] = useState<DraftWorkspaceState>({
    baselineByJobId: {},
    cacheByJobId: {},
    current: emptyJobForm(),
  });

  useEffect(() => {
    window.localStorage.setItem(
      `${OPEN_JOB_TABS_STORAGE_PREFIX}${tenantSlug || 'default'}`,
      JSON.stringify(openJobIds),
    );
  }, [openJobIds, tenantSlug]);
  const draft = draftState.current;
  const deferredDraftState = useDeferredValue(draftState);
  const deferredDraft = deferredDraftState.current;
  const draftCacheByJobId = deferredDraftState.cacheByJobId;
  const draftBaselineByJobId = deferredDraftState.baselineByJobId;
  const previewDefaults = useGetSystemDefaults();
  const [previewConfigOpen, setPreviewConfigOpen] = useState<{ jobId: number | null | undefined } | null>(
    null,
  );
  const previewDialogRequestRef = useRef(0);
  useEffect(() => {
    previewDialogRequestRef.current += 1;
    return () => {
      previewDialogRequestRef.current += 1;
    };
  }, [selectedJobId]);
  const [previewParallelism, setPreviewParallelism] = useState('1');
  const [previewTimeoutSeconds, setPreviewTimeoutSeconds] = useState('60');
  const validPreviewTimeout =
    /^\d+$/.test(previewTimeoutSeconds) &&
    Number(previewTimeoutSeconds) >= 1 &&
    Number(previewTimeoutSeconds) <= 1800;
  const batchPreview = draft.runtimeMode === 'BATCH';
  const validPreviewParallelism =
    /^\d+$/.test(previewParallelism) && Number(previewParallelism) >= 1 && Number(previewParallelism) <= 1024;
  const [previewTab, setPreviewTab] = useState<'result' | 'output'>('result');
  const [draftSource, setDraftSource] = useState<{ clusterId?: number; jobId: number | null } | null>(null);
  const markDraftSaved = useCallback(
    (jobId: number, savedDraft: JobRequest) => {
      setDraftState((state) => ({
        ...state,
        baselineByJobId: { ...state.baselineByJobId, [jobId]: savedDraft },
        cacheByJobId: { ...state.cacheByJobId, [jobId]: savedDraft },
        current: draftSource?.jobId === jobId ? savedDraft : state.current,
      }));
    },
    [draftSource?.jobId],
  );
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
    handleOpsTargetFilterChange,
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
    opsTargetFilter,
    selectedOpsJobIds,
    setOpsPage,
    setOpsPageSize,
    setOpsSelectionMode,
    setSelectedOpsJobIds,
  } = useDevelopmentOpsState();
  const [jobGroupOverrides, setJobGroupOverrides] = useState<Record<number, string>>({});
  const [confirmDialog, setConfirmDialog] = useState<DevelopmentConfirmDialogState | null>(null);
  const [renameJob, setRenameJob] = useState<JobResponse | null>(null);
  const [renameJobName, setRenameJobName] = useState('');

  const setSelectedJobId = useCallback(
    (jobId: number | null) => {
      if (controlledSelectedJobId === undefined) {
        setUncontrolledSelectedJobId(jobId);
      }
      onSelectedJobChange?.(jobId);
    },
    [controlledSelectedJobId, onSelectedJobChange],
  );

  const openJobTab = useCallback(
    (jobId: number) => {
      setOpenJobIds((current) => appendJobTabIds(current, selectedJobId, jobId));
      setSelectedJobId(jobId);
    },
    [selectedJobId, setSelectedJobId],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedJobSearch(jobSearch), 300);
    return () => window.clearTimeout(timer);
  }, [jobSearch]);

  useEffect(() => {
    const timer = window.setTimeout(() => setAnalyzedSql(draft.content ?? ''), 300);
    return () => window.clearTimeout(timer);
  }, [draft.content]);

  const clusters = useWorkspaceFlinkRuntimes(hasToken);
  const jobs = useDevelopmentJobIndex(hasToken && viewMode === 'develop');
  const searchedJobs = useDevelopmentJobIndex(
    hasToken && viewMode === 'develop' && Boolean(debouncedJobSearch.trim()),
    debouncedJobSearch,
  );
  const opsJobFilters = {
      jobName: debouncedOpsJobNameKeyword.trim() || undefined,
      jobTags: debouncedOpsTagKeyword.trim() || undefined,
      status: opsStatusParam(opsStatusFilter),
      k8sStatus: opsK8sStatusFilter === 'all' ? undefined : opsK8sStatusFilter,
      jobType: opsTypeFilter === 'all' ? undefined : opsTypeFilter,
      runtimeMode: opsModeFilter === 'all' ? undefined : opsModeFilter,
      targets: opsTargetFilter === 'all' ? undefined : opsTargetFilter,
      sort: opsSortField,
      order: opsSortOrder,
  };
  const opsJobs = useListJobs(
    {
      isPager: 1,
      page: opsPage,
      size: opsPageSize,
      ...opsJobFilters,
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
    refetchVariables,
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

  const clusterList = useMemo(() => clusters.data ?? [], [clusters.data]);
  const firstClusterId = clusterList.find((cluster) =>
    isRuntimeAvailableForExecutionMode(cluster, 'standalone'),
  )?.id;
  const baseJobs = useMemo(
    () => (hasToken ? (jobs.data ?? []) : []),
    [hasToken, jobs.data],
  );
  const currentJobs = useMemo(
    () =>
      baseJobs.map((job) => {
        if (!job.id || !(job.id in jobGroupOverrides)) return job;
        const override = jobGroupOverrides[job.id];
        return (job.jobGroup ?? '') === override ? job : { ...job, jobGroup: override };
      }),
    [baseJobs, jobGroupOverrides],
  );

  const allGroupKeys = useMemo(
    () =>
      Array.from(new Set(currentJobs.map((job) => normalizeGroupPath(job.jobGroup)).filter(Boolean))).sort(
        (a, b) => a.localeCompare(b),
      ),
    [currentJobs],
  );
  const selectedJobSummary = useMemo(
    () => currentJobs.find((job) => job.id === selectedJobId) ?? currentJobs[0] ?? null,
    [currentJobs, selectedJobId],
  );
  const selectedJobQuery = useGetJob(selectedJobSummary?.id ?? 0, {
    query: { enabled: hasToken && viewMode === 'develop' && Boolean(selectedJobSummary?.id) },
  });
  const { refetch: refetchSelectedJob } = selectedJobQuery;
  useEffect(() => {
    if (hasToken && viewMode === 'develop' && selectedJobSummary?.id && rightPanelTab === 'references' && !settingsCollapsed) {
      void refetchSelectedJob({ cancelRefetch: false });
    }
  }, [hasToken, viewMode, selectedJobSummary?.id, rightPanelTab, settingsCollapsed, refetchSelectedJob]);
  const selectedJob = useMemo(
    () => selectedJobQuery.data
      ? {
          ...selectedJobQuery.data,
          ...selectedJobSummary,
          serverConnectionId: selectedJobSummary?.serverConnectionId ?? selectedJobQuery.data.serverConnectionId,
          starrocksConnectionId: selectedJobQuery.data.starrocksConnectionId,
          dataSourceConnectionId: selectedJobQuery.data.dataSourceConnectionId,
        }
      : null,
    [selectedJobQuery.data, selectedJobSummary],
  );
  const currentJobIds = useMemo(
    () => new Set(currentJobs.map((job) => job.id).filter((id): id is number => Boolean(id))),
    [currentJobs],
  );
  const effectiveOpenJobIds = useMemo(() => {
    const validIds = Array.from(new Set(openJobIds.filter((jobId) => currentJobIds.has(jobId))));
    const selectedDevelopJobId = viewMode === 'develop' ? selectedJobSummary?.id : undefined;
    if (!selectedDevelopJobId || validIds.includes(selectedDevelopJobId)) {
      return validIds;
    }
    return [...validIds, selectedDevelopJobId];
  }, [currentJobIds, openJobIds, selectedJobSummary?.id, viewMode]);
  const openJobs = useMemo(
    () =>
      effectiveOpenJobIds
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
      if (
        jobDraft &&
        baseline &&
        JSON.stringify(normalizeDraftForCompare(jobDraft)) !==
          JSON.stringify(normalizeDraftForCompare(baseline))
      ) {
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
    return (searchedJobs.data ?? []).map((job) => {
      if (!job.id || !(job.id in jobGroupOverrides)) return job;
      return { ...job, jobGroup: jobGroupOverrides[job.id] };
    });
  }, [currentJobs, debouncedJobSearch, jobGroupOverrides, searchedJobs.data]);
  const opsRows = useMemo(() => normalizeJobs(opsJobs.data), [opsJobs.data]);
  const refetchDevelopJobs = useCallback(async () => {
    await Promise.all([refetchJobs(), debouncedJobSearch.trim() ? refetchSearchedJobs() : Promise.resolve()]);
  }, [debouncedJobSearch, refetchJobs, refetchSearchedJobs]);
  const refetchActiveJobs = useCallback(async () => {
    await Promise.all([
      viewMode === 'ops' ? refetchOpsJobs() : refetchDevelopJobs(),
      refetchVariables(),
    ]);
  }, [refetchDevelopJobs, refetchOpsJobs, refetchVariables, viewMode]);
  const refetchAllJobs = useCallback(async () => {
    await Promise.all([refetchDevelopJobs(), refetchOpsJobs()]);
  }, [refetchDevelopJobs, refetchOpsJobs]);
  const refetchActiveJobsAndClusters = useCallback(async () => {
    await Promise.all([refetchActiveJobs(), refetchClusters()]);
  }, [refetchActiveJobs, refetchClusters]);
  const selectedOpsJobs = useMemo(() => {
    const selectedIds = new Set(selectedOpsJobIds);
    return opsRows.filter((job) => job.id && selectedIds.has(job.id));
  }, [opsRows, selectedOpsJobIds]);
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
    () =>
      opsK8sStatusFilters.map((filter) => ({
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
    handleRunPaimonTableStartupChange,
    handleRunPaimonStartupEnabledChange,
    handleRunSavepointPathChange,
    handleStopJobSubmit,
    handlePublish,
    publishDialog,
    publishSubmitting,
    closePublishDialog,
    confirmPublishVersion,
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
    runPaimonSourceTables,
    runPaimonStartupByTable,
    runPaimonSourcesLoading,
    runPaimonStartupEnabled,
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
    onDraftSaved: markDraftSaved,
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
    legacyGroupCount,
    confirmLegacyGroupsImport,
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
    const groups = new Map<string, JobResponse[]>();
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
  const jobsSearchLoading =
    Boolean(debouncedJobSearch.trim()) &&
    !searchedJobs.data &&
    (searchedJobs.isLoading || searchedJobs.isFetching);
  const clustersInitialLoading = hasToken && !clusters.data && (clusters.isLoading || clusters.isFetching);
  const developInitialLoading = viewMode === 'develop' && (jobsInitialLoading || clustersInitialLoading);
  const developRefreshing =
    !developInitialLoading && (jobs.isFetching || searchedJobs.isFetching || clusters.isFetching);
  const opsInitialLoading =
    viewMode === 'ops' &&
    !opsJobs.data &&
    (opsJobs.isLoading || opsJobs.isFetching) &&
    !opsJobNameKeyword &&
    !opsTagKeyword;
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

  const setDraftAndCache = useCallback(
    (nextDraft: JobRequest | ((current: JobRequest) => JobRequest)) => {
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
    },
    [draftSource],
  );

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
    previewHeight,
    setDraft: setDraftAndCache,
    setPreviewHeight,
    setPreviewTab,
  });

  useJobAutoRefresh(viewMode === 'ops' ? opsRows : baseJobs, refetchDevelopJobs, refetchOpsJobs, viewMode);

  const closeJobTabsImmediately = useCallback(
    async (jobIds: number[]) => {
      if (effectiveOpenJobIds.length <= 1) return;
      const closeIdSet = new Set(jobIds);
      const firstClosedIndex = effectiveOpenJobIds.findIndex((id) => closeIdSet.has(id));
      if (firstClosedIndex === -1) return;
      const next = effectiveOpenJobIds.filter((id) => !closeIdSet.has(id));
      if (next.length === 0) return;
      if (!(await stopPreviewsForContexts(jobIds))) return;
      setDraftState((state) => ({
        ...state,
        baselineByJobId: Object.fromEntries(
          Object.entries(state.baselineByJobId).filter(([id]) => !closeIdSet.has(Number(id))),
        ),
        cacheByJobId: Object.fromEntries(
          Object.entries(state.cacheByJobId).filter(([id]) => !closeIdSet.has(Number(id))),
        ),
      }));
      setOpenJobIds(next);
      if (selectedJobSummary?.id && closeIdSet.has(selectedJobSummary.id)) {
        const fallbackIndex = Math.min(firstClosedIndex, next.length - 1);
        setSelectedJobId(next[fallbackIndex] ?? null);
      }
    },
    [effectiveOpenJobIds, selectedJobSummary, setSelectedJobId, stopPreviewsForContexts],
  );

  const handleCloseJobTabs = useCallback(
    (jobIds: number[]) => {
      const targetIds = Array.from(new Set(jobIds)).filter((jobId) => effectiveOpenJobIds.includes(jobId));
      if (!targetIds.length) return;
      if (targetIds.some((jobId) => dirtyJobIds.has(jobId))) {
        setPendingCloseJobIds(targetIds);
        return;
      }
      void closeJobTabsImmediately(targetIds);
    },
    [closeJobTabsImmediately, dirtyJobIds, effectiveOpenJobIds],
  );

  const handleCloseJobTab = useCallback(
    (jobId: number) => {
      handleCloseJobTabs([jobId]);
    },
    [handleCloseJobTabs],
  );

  useEffect(() => {
    const nextJobId = selectedJob?.id ?? null;
    if (draftSource && draftSource.clusterId === firstClusterId && draftSource.jobId === nextJobId) {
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
        current:
          (nextJobId ? state.cacheByJobId[nextJobId] : undefined) ?? formFromJob(selectedJob, firstClusterId),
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
    const nextNameError = jobNameError(nextName);
    if (nextNameError) {
      toast.error(nextNameError);
      return;
    }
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
    await handleSave();
  }

  return {
    handleSaveCurrentJob,
    sidebarCollapsed,
    viewMode,
    sidebarWidth,
    leftPanelTab,
    setLeftPanelTab,
    setSidebarCollapsed,
    handleOpsSelectionModeChange,
    setOpsSelectionMode,
    setSelectedOpsJobIds,
    onViewModeChange,
    openCreateJob,
    handleRefreshJobs,
    toggleSidebar,
    opsSelectionMode,
    opsInitialLoading,
    opsRefreshing,
    developInitialLoading,
    developRefreshing,
    collapsedGroups,
    dragOverGroupKey,
    dragOverRoot,
    draggingGroupKey,
    draggingJobId,
    groupTree,
    legacyGroupCount,
    confirmLegacyGroupsImport,
    jobSearch,
    jobsSearchLoading,
    openCreateGroup,
    setDragOverGroupKey,
    setDraggingGroupKey,
    setDraggingJobId,
    setDragOverRoot,
    handleGroupDrop,
    handleRootDrop,
    openGroupContextMenu,
    openJobContextMenu,
    setJobSearch,
    jobTransfer,
    openJobTab,
    toggleGroup,
    selectedJobSummary,
    ungroupedJobs,
    sqlPlaceholders,
    deletingVariable,
    variablesLoading,
    handleCreateVariable,
    handleDeleteVariable,
    handleUpdateVariable,
    variableRows,
    startSidebarResize,
    cancelJob,
    clusterAddressById,
    clusterList,
    clusterNameById,
    draft,
    dirtyJobIds,
    groupOptions,
    hasJobs,
    isRunning,
    isSql,
    selectedJob,
    openJobs,
    handleCancel,
    handleCancelJob,
    handleDraftChange,
    setPreviewData,
    setPreviewHeight,
    handleDelete,
    handleEditJob,
    handleForceCancelJob,
    handleFormatSql,
    handleOpsJobNameSearchChange,
    handleOpsTagSearchChange,
    handleUpdateJobTags,
    handleBatchCancelJobs,
    handleBatchDeleteJobs,
    handleBatchPublishJobs,
    handleBatchRunJobs,
    openBatchSavepoint,
    setOpsPage,
    setOpsPageSize,
    handlePublishJob,
    handleRecoverRuntimeJob,
    openJobSavepoint,
    handleOpsSortChange,
    handleOpsFilterChange,
    handleOpsTypeFilterChange,
    handleOpsModeFilterChange,
    handleOpsTargetFilterChange,
    previewDialogRequestRef,
    previewDefaults,
    setPreviewParallelism,
    setPreviewTimeoutSeconds,
    setPreviewConfigOpen,
    selectedJobId,
    startVerticalResize,
    setSqlCheckOutputText,
    stopPreview,
    setPreviewTab,
    previewHeight,
    runWithOutput,
    handleRun,
    handleRunJob,
    handlePublish,
    publishDialog,
    publishSubmitting,
    closePublishDialog,
    confirmPublishVersion,
    handleCloseJobTab,
    handleCloseJobTabs,
    handleValidateSql,
    refetchAllJobs,
    startSettingsResize,
    toggleSettingsPanel,
    operatingJobIds,
    publishPending,
    opsRows,
    opsJobNameKeyword,
    opsTagKeyword,
    opsPage,
    opsPageCount,
    opsPageSize,
    opsSortField,
    opsSortOrder,
    opsFilterOptions,
    opsStatusFilter,
    opsK8sStatusFilterOptions,
    opsK8sStatusFilter,
    handleOpsK8sStatusFilterChange,
    opsTotal,
    opsTypeFilterOptions,
    opsTypeFilter,
    opsModeFilterOptions,
    opsModeFilter,
    opsTargetFilter,
    previewData,
    activePreviewJobIds,
    previewLoading,
    previewRunning,
    sqlCheckLoading,
    validatingSql,
    hasPreviewOutput,
    sqlCheckOutputText,
    previewOutputLoading,
    sqlPreviewOutputText,
    previewOutputText,
    previewTab,
    rightPanelTab,
    saving,
    selectedOpsJobIds,
    selectedOpsJobs,
    setRightPanelTab,
    settingsCollapsed,
    settingsWidth,
    sqlSchema,
    sqlValidationDiagnostic,
    unresolvedSqlPlaceholders,
    groupContextMenu,
    jobContextMenu,
    handleContextDelete,
    setJobContextMenu,
    setRenameJob,
    setRenameJobName,
    handleCreateJobInGroup,
    handleCreateSubGroup,
    handleDeleteGroup,
    handleOpenEditGroup,
    pendingCloseJobIds,
    setPendingCloseJobIds,
    closeJobTabsImmediately,
    previewConfigOpen,
    validPreviewParallelism,
    batchPreview,
    validPreviewTimeout,
    resetDraftOutput,
    handlePreview,
    previewParallelism,
    previewTimeoutSeconds,
    batchSavepointJobs,
    confirmDialog,
    setConfirmDialog,
    createGroupOpen,
    createOpen,
    deleteJob,
    editGroupName,
    editGroupOpen,
    editGroupParent,
    editingGroupPath,
    newGroupName,
    newGroupParent,
    newJob,
    renameJobName,
    renameJob,
    handleConfirmDialogOpenChange,
    handleConfirmSubmit,
    handleCreateGroup,
    handleCreate,
    handleEditGroup,
    setEditGroupName,
    handleEditGroupOpenChange,
    setEditGroupParent,
    setNewGroupName,
    setCreateGroupOpen,
    setNewGroupParent,
    setNewJob,
    setCreateOpen,
    renameJobMutation,
    handleRenameJob,
    closeSavepointDialog,
    handleTriggerSavepoint,
    setSavepointTarget,
    setRunJob,
    handleRunJobSubmit,
    handleRunPaimonTableStartupChange,
    handleRunPaimonStartupEnabledChange,
    handleRunSavepointPathChange,
    setStopJobs,
    handleStopJobSubmit,
    setStopWithSavepoint,
    runJob,
    runPaimonSourceTables,
    runPaimonStartupByTable,
    runPaimonSourcesLoading,
    runPaimonStartupEnabled,
    runSavepointPath,
    runSavepoints,
    runSavepointsLoading,
    runSubmitting,
    savepointJob,
    savepointTarget,
    stopJobs,
    stopWithSavepoint,
    submitPending,
    triggerSavepointPending,
    updatePending,
  };
}
