'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { keepPreviousData } from '@tanstack/react-query';
import { PlayCircle } from 'lucide-react';
import {
  type FlinkSqlValidateResponse,
  type FlinkJobResponse,
  type FlinkJobRequest,
  useCancelFlinkJob,
  useCreateFlinkJob,
  useDeleteFlinkJob,
  useExecuteFlinkSqlPreview,
  useListFlinkRuntimes,
  useListFlinkJobs,
  usePublishFlinkJob,
  useDebugFlinkJob,
  useStartFlinkJob,
  useTriggerFlinkSavepoint,
  useUpdateFlinkJob,
  useValidateFlinkSql,
} from '@/shared/api';
import { Tooltip } from '@/components/ui';
import {
  DevelopmentContextMenus,
  DevelopmentJobSidebar,
  JobTransferModals,
  DevelopmentMainContent,
  DevelopmentModals,
  LeftPanelTabs,
  type DevelopmentViewMode,
  type LeftPanelTab,
  VariablesPanel,
} from '@/features/development/components';
import { emptyJobForm, extractSqlSchema, formFromJob, formatSql } from '@/features/development/lib/job-forms';
import { jobTypeLabel } from '@/features/development/lib/job-labels';
import { isRuntimeAvailableForExecutionMode } from '@/features/development/lib/execution-mode';
import type { SqlValidationDiagnostic } from '@/features/development/lib/sql-editor-diagnostics';
import {
  extractSqlPlaceholders,
} from '@/features/development/lib/variables';
import {
  buildGroupTree,
  normalizeGroupPath,
  normalizeJobs,
} from '@/features/development/lib/job-groups';
import {
  useRuntimeIndex,
  useDevelopmentJobActions,
  useDevelopmentJobTransfer,
  useDevelopmentJobGroups,
  useDevelopmentLayoutState,
  useDevelopmentOpsState,
  useDevelopmentDraftOutput,
  type OpsStatusFilter,
  type OpsK8sStatusFilter,
  type OpsTypeFilter,
  type OpsModeFilter,
  useDevelopmentSqlPreview,
  useDevelopmentVariables,
  useJobAutoRefresh,
} from '@/features/development/hooks';
import type { DevelopmentConfirmDialogState } from '@/features/development/types';
import { useAuthStore } from '@/stores/auth-store';
import { getErrorMessage } from '@/lib/error-message';
import type { ExtendedFlinkJob } from '@/types/extended';
import { toast } from 'sonner';

const opsStatusFilters: OpsStatusFilter[] = ['all', 'running', 'abnormal', 'created', 'canceled', 'finished'];
const opsK8sStatusFilters: OpsK8sStatusFilter[] = ['all', 'running', 'deploying', 'abnormal', 'finished', 'canceled', 'suspended', 'not_running', 'non_k8s'];
const opsTypeFilters: OpsTypeFilter[] = ['all', 'SQL', 'JAR', 'PYTHON'];
const opsModeFilters: OpsModeFilter[] = ['all', 'STREAMING', 'BATCH'];

function opsModeFilterLabel(filter: OpsModeFilter) {
  if (filter === 'all') return '全部';
  if (filter === 'STREAMING') return '流';
  if (filter === 'BATCH') return '批';
  return filter;
}

function opsStatusFilterLabel(filter: OpsStatusFilter) {
  const labels: Record<OpsStatusFilter, string> = {
    all: '全部',
    running: '运行中',
    abnormal: '异常',
    created: '已创建',
    canceled: '已取消',
    finished: '已完成',
  };
  return labels[filter];
}

function opsStatusParam(filter: OpsStatusFilter) {
  if (filter === 'all') return undefined;
  if (filter === 'abnormal') return 'FAILED,ERROR';
  if (filter === 'canceled') return 'CANCELED,CANCELLED';
  if (filter === 'finished') return 'FINISHED';
  return filter.toUpperCase();
}

function opsK8sStatusFilterLabel(filter: OpsK8sStatusFilter) {
  const labels: Record<OpsK8sStatusFilter, string> = {
    all: '全部',
    running: '运行中',
    deploying: '部署中',
    abnormal: '异常',
    finished: '已完成',
    canceled: '已取消',
    suspended: '已暂停',
    not_running: '未运行',
    non_k8s: '非 K8s',
  };
  return labels[filter];
}

function opsTypeFilterLabel(filter: OpsTypeFilter) {
  if (filter === 'all') return '全部';
  return jobTypeLabel(filter);
}

function formatSqlCheckOutput(result: FlinkSqlValidateResponse) {
  const lines: string[] = [];
  lines.push(`SQL 检查${result.valid ? '通过' : '失败'}`);
  if (result.message) lines.push(result.message);
  lines.push(`语句数: ${result.statementCount ?? result.results?.length ?? 0}`);
  lines.push('');

  for (const item of result.results ?? []) {
    const parseOk = item.parseTrue ? '通过' : '失败';
    const explainOk = item.explainTrue ? '通过' : '失败';
    lines.push(`[#${item.index ?? '-'}] ${item.type ?? 'SQL'}  语法: ${parseOk}  逻辑: ${explainOk}  耗时: ${item.explainTimeMs ?? 0}ms`);
    if (item.sql) {
      lines.push('SQL:');
      lines.push(item.sql);
    }
    if (item.explain) {
      lines.push('Plan:');
      lines.push(item.explain);
    }
    if (item.error) {
      lines.push('Error:');
      lines.push(item.error);
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}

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
  const [leftPanelTab, setLeftPanelTab] = useState<LeftPanelTab>('jobs');
  const [draft, setDraft] = useState<FlinkJobRequest>(emptyJobForm());
  const [previewTab, setPreviewTab] = useState<'result' | 'output'>('result');
  const [draftSource, setDraftSource] = useState<{ clusterId?: number; jobId: number | null } | null>(null);
  const [jobSearch, setJobSearch] = useState('');
  const [sqlCheckOutputText, setSqlCheckOutputText] = useState('');
  const [sqlCheckLoading, setSqlCheckLoading] = useState(false);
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
  const [sqlValidationDiagnostic, setSqlValidationDiagnostic] = useState<SqlValidationDiagnostic | null>(null);

  const setSelectedJobId = useCallback((jobId: number | null) => {
    if (controlledSelectedJobId === undefined) {
      setUncontrolledSelectedJobId(jobId);
    }
    onSelectedJobChange?.(jobId);
  }, [controlledSelectedJobId, onSelectedJobChange]);

  const clusters = useListFlinkRuntimes(undefined, { query: { enabled: hasToken } });
  const jobs = useListFlinkJobs({ isPager: 0, page: 1, size: 100 }, { query: { enabled: hasToken } });
  const opsJobs = useListFlinkJobs(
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
    { query: { enabled: hasToken && viewMode === 'ops', placeholderData: keepPreviousData } },
  );
  const refetchClusters = clusters.refetch;
  const refetchJobs = jobs.refetch;
  const refetchOpsJobs = opsJobs.refetch;
  const createJob = useCreateFlinkJob();
  const updateJob = useUpdateFlinkJob();
  const deleteJob = useDeleteFlinkJob();
  const cancelJob = useCancelFlinkJob();
  const startJob = useStartFlinkJob();
  const debugJob = useDebugFlinkJob();
  const publishJob = usePublishFlinkJob();
  const triggerSavepoint = useTriggerFlinkSavepoint();
  const previewSql = useExecuteFlinkSqlPreview();
  const validateSql = useValidateFlinkSql();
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
    setSettingsWidth,
    setSidebarCollapsed,
    setSidebarWidth,
    sidebarCollapsed,
    sidebarWidth,
    startHorizontalResize,
    startVerticalResize,
    toggleSettingsPanel,
    toggleSidebar,
  } = useDevelopmentLayoutState();

  const clusterList = useMemo(() => clusters.data?.list ?? [], [clusters.data]);
  const firstClusterId = clusterList.find((cluster) => (
    isRuntimeAvailableForExecutionMode(cluster, 'standalone')
  ))?.id;
  const baseJobs = useMemo(() => (hasToken ? normalizeJobs(jobs.data) : []), [hasToken, jobs.data]);
  const currentJobs = useMemo(
    () => baseJobs.map((job) => {
      if (!job.id || !(job.id in jobGroupOverrides)) return job;
      const override = jobGroupOverrides[job.id];
      return (job.jobGroup ?? '') === override ? job : { ...job, jobGroup: override };
    }),
    [baseJobs, jobGroupOverrides],
  );

  useEffect(() => {
    if (!hasToken) return;
    void refetchClusters();
    void refetchJobs();
    if (viewMode === 'ops') {
      void refetchOpsJobs();
    }
  }, [hasToken, refetchClusters, refetchJobs, refetchOpsJobs, viewMode]);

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
  const selectedJob = currentJobs.find((job) => job.id === selectedJobId) ?? currentJobs[0] ?? null;
  const {
    outputLoading: previewOutputLoading,
    outputText: previewOutputText,
    reset: resetDraftOutput,
    runWithOutput,
  } = useDevelopmentDraftOutput({
    enabled: hasToken,
    selectedJob,
  });
  const filteredJobs = currentJobs.filter((job) => {
    const keyword = jobSearch.trim().toLowerCase();
    if (!keyword) return true;
    return `${job.jobName ?? ''} ${job.status ?? ''} ${job.jobType ?? ''}`.toLowerCase().includes(keyword);
  });
  const opsRows = useMemo(() => normalizeJobs(opsJobs.data), [opsJobs.data]);
  const selectedOpsJobs = useMemo(
    () => opsRows.filter((job) => job.id && selectedOpsJobIds.includes(job.id)),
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
    handleBatchRunJobs,
    handleCancel,
    handleCancelJob,
    handleCreate,
    deleteJobImmediately,
    handleDelete,
    handleEditJob,
    handleRun,
    handleRunJob,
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
    savepointCancel,
    savepointJob,
    savepointTarget,
    setCreateOpen,
    setNewJob,
    setSavepointCancel,
    setSavepointTarget,
    submitPending,
    publishPending,
    triggerSavepointPending,
    updatePending,
  } = useDevelopmentJobActions({
    cancelJob,
    deleteJob,
    draft,
    firstClusterId,
    jobsRefetch: async () => {
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
    },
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
    startJob,
    debugJob,
    publishJob,
    createJob,
    triggerSavepoint,
    updateJob,
  });
  const jobTransfer = useDevelopmentJobTransfer({
    clusterList,
    jobsRefetch: async () => {
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
    },
    setSelectedJobId,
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
    firstClusterId,
    groupKeys: allGroupKeys,
    jobsRefetch: async () => {
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
    },
    deleteJobImmediately,
    onDeleteJob: handleDelete,
    onOpenCreateJob: openCreateJob,
    selectedJobId,
    setConfirmDialog,
    setJobGroupOverrides,
    setSelectedJobId,
    updateJob,
  });
  const jobGroups = useMemo(() => {
    const groupNames = new Set<string>(customGroups);
    const groups = new Map<string, ExtendedFlinkJob[]>();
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
  const clustersInitialLoading = hasToken && !clusters.data && (clusters.isLoading || clusters.isFetching);
  const developInitialLoading = viewMode === 'develop' && (jobsInitialLoading || clustersInitialLoading);
  const developRefreshing = !developInitialLoading && (jobs.isFetching || clusters.isFetching);
  const opsInitialLoading = viewMode === 'ops' && !opsJobs.data && (opsJobs.isLoading || opsJobs.isFetching) && !opsJobNameKeyword && !opsTagKeyword;
  const opsRefreshing = viewMode === 'ops' && !opsInitialLoading && opsJobs.isFetching;
  const {
    handlePreview,
    previewData,
    previewLoading,
    setPreviewData,
  } = useDevelopmentSqlPreview({
    draft,
    previewSql,
    setPreviewHeight,
  });

  useJobAutoRefresh(baseJobs, jobs.refetch, opsJobs.refetch, viewMode);

  const nextDraftSource = { clusterId: firstClusterId, jobId: selectedJob?.id ?? null };
  if (
    !draftSource ||
    draftSource.clusterId !== nextDraftSource.clusterId ||
    draftSource.jobId !== nextDraftSource.jobId
  ) {
    const selectedJobChanged = draftSource !== null && draftSource.jobId !== nextDraftSource.jobId;
    setDraftSource(nextDraftSource);
    setDraft(formFromJob(selectedJob, firstClusterId));
    setPreviewData(null);
    if (selectedJobChanged) {
      resetDraftOutput();
    }
    setSqlValidationDiagnostic(null);
    setSqlCheckOutputText('');
  }

  const sqlPlaceholders = useMemo(() => extractSqlPlaceholders(draft.content), [draft.content]);
  const unresolvedSqlPlaceholders = useMemo(() => {
    const defined = new Set(variableRows.map((item) => item.variableName).filter(Boolean));
    return sqlPlaceholders.filter((name) => !defined.has(name));
  }, [sqlPlaceholders, variableRows]);
  const sqlSchema = useMemo(() => extractSqlSchema(draft.content ?? ''), [draft.content]);

  function handleFormatSql() {
    if (!isSql) return;
    const content = draft.content?.trim();
    if (!content) {
      toast.error('请输入 SQL 内容');
      return;
    }
    try {
      setDraft({ ...draft, content: formatSql(content) });
    } catch (error) {
      toast.error(getErrorMessage(error, 'SQL 格式化失败'));
    }
  }

  function handleDraftChange(nextDraft: FlinkJobRequest) {
    if (nextDraft.content !== draft.content) {
      setSqlValidationDiagnostic(null);
      setSqlCheckOutputText('');
    }
    setDraft(nextDraft);
  }

  async function handleValidateSql() {
    if (!draft.clusterId) {
      toast.error('请先选择 Flink 运行时');
      return;
    }
    if (!draft.content?.trim()) {
      toast.error('请输入 SQL 内容');
      return;
    }
    setSqlCheckOutputText('');
    setPreviewTab('output');
    if (previewHeight < 180) setPreviewHeight(260);
    setSqlCheckLoading(true);
    try {
      const result = await validateSql.mutateAsync({
        data: {
          clusterId: draft.clusterId,
          sql: draft.content,
        },
      });
      setSqlCheckOutputText(formatSqlCheckOutput(result));
      if (result.valid) {
        setSqlValidationDiagnostic(null);
        toast.success(result.message || `SQL 检查通过，共 ${result.statementCount ?? 0} 条语句`);
        return;
      }
      const firstError = result.results?.find((item) => !item.parseTrue || !item.explainTrue);
      setSqlValidationDiagnostic({
        line: result.line ?? 1,
        column: result.column ?? 1,
        message: firstError?.error || result.message || 'SQL 检查失败',
      });
      toast.error(result.message || 'SQL 检查失败');
    } catch (error) {
      const message = getErrorMessage(error, 'SQL 检查失败');
      setSqlCheckOutputText(message);
      toast.error(message);
    } finally {
      setSqlCheckLoading(false);
    }
  }

  async function handleRefreshJobs() {
    try {
      await Promise.all([jobs.refetch(), opsJobs.refetch(), clusters.refetch()]);
    } catch (error) {
      toast.error(getErrorMessage(error, '刷新失败'));
    }
  }

  async function handleUpdateJobTags(job: FlinkJobResponse, tags: string) {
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
        setDraft((current) => ({ ...current, jobTags: tags }));
      }
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.success(tags ? '标签已更新' : '标签已清空');
    } catch (error) {
      toast.error(getErrorMessage(error, '标签更新失败'));
      throw error;
    }
  }

  async function handleSelectRestorePoint(path: string) {
    if (!selectedJob?.id) {
      toast.error('请先选择作业');
      return;
    }
    const nextDraft = { ...draft, savepointPath: path };
    const payload = { ...nextDraft };
    delete payload.applicationImage;
    try {
      await updateJob.mutateAsync({ id: selectedJob.id, data: payload });
      setDraft(nextDraft);
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.success(path ? '已保存恢复点，下一次启动将从该 Savepoint 恢复' : '已清空恢复点');
    } catch (error) {
      toast.error(getErrorMessage(error, path ? '保存恢复点失败' : '清空恢复点失败'));
      throw error;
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
                loading={developInitialLoading}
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
                onSelectJob={(job) => job.id && setSelectedJobId(job.id)}
                onToggleGroup={toggleGroup}
                selectedJobId={selectedJob?.id}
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
              onMouseDown={(event) => startHorizontalResize(event, sidebarWidth, setSidebarWidth, { min: 300, max: 480 })}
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
          groupOptions={groupOptions}
          hasJobs={hasJobs}
          initialLoading={developInitialLoading}
          isRunning={isRunning}
          isSql={isSql}
          jobDescription={draft.description || selectedJob?.description || ''}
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
          onExpandPreview={() => setPreviewHeight(224)}
          onFormatSql={handleFormatSql}
          onJobNameKeywordChange={handleOpsJobNameSearchChange}
          onTagKeywordChange={handleOpsTagSearchChange}
          onUpdateJobTags={handleUpdateJobTags}
          onOpsBatchCancel={handleBatchCancelJobs}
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
          onOpsRefresh={() => void handleRefreshJobs()}
          onOpsSavepoint={openJobSavepoint}
          onOpsSortChange={handleOpsSortChange}
          onOpsStatusFilterChange={handleOpsFilterChange}
          onOpsTypeFilterChange={handleOpsTypeFilterChange}
          onOpsModeFilterChange={handleOpsModeFilterChange}
          onPreview={() => {
            setSqlCheckOutputText('');
            setPreviewTab('result');
            void handlePreview(previewHeight);
          }}
          onPreviewResizeStart={startVerticalResize}
          onRun={async () => {
            setSqlCheckOutputText('');
            setPreviewTab('output');
            if (previewHeight < 140) setPreviewHeight(224);
            await runWithOutput(handleRun);
          }}
          onRunJob={handleRunJob}
          onPublish={handlePublish}
          onSave={handleSave}
          onSelectRestorePoint={handleSelectRestorePoint}
          onValidateSql={handleValidateSql}
          onVersionsChanged={async () => {
            await Promise.all([jobs.refetch(), opsJobs.refetch()]);
          }}
          onSelectedOpsJobIdsChange={setSelectedOpsJobIds}
          onSelectionModeChange={handleOpsSelectionModeChange}
          onSettingsResizeStart={(event) => startHorizontalResize(event, settingsWidth, setSettingsWidth, { direction: 'left', min: 440, max: 860 })}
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
          previewHeight={previewHeight}
          previewLoading={previewLoading}
          previewOutputLoading={sqlCheckLoading || validateSql.isPending || (!sqlCheckOutputText && previewOutputLoading)}
          previewOutputText={sqlCheckOutputText || previewOutputText}
          previewTab={previewTab}
          rightPanelTab={rightPanelTab}
          saveDisabled={!selectedJob || saving}
          saving={saving}
          selectedJob={selectedJob}
          selectedJobId={selectedJob?.id}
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
          validatingSql={validateSql.isPending}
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
        importOpen={jobTransfer.importOpen}
        importPending={jobTransfer.importPending}
        importValidation={jobTransfer.importValidation}
        onCopyDraftChange={jobTransfer.setCopyDraft}
        onCopyOpenChange={jobTransfer.setCopyOpen}
        onCopySubmit={jobTransfer.submitCopy}
        onImportFile={jobTransfer.selectImportFile}
        onImportOpenChange={jobTransfer.setImportOpen}
        onImportSubmit={jobTransfer.submitImport}
        validateImportPending={jobTransfer.validateImportPending}
      />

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
        onSavepointCancelChange={setSavepointCancel}
        onSavepointOpenChange={(open) => {
          if (!open) {
            closeSavepointDialog();
          }
        }}
        onSavepointSubmit={handleTriggerSavepoint}
        onSavepointTargetChange={setSavepointTarget}
        savepointCancel={savepointCancel}
        savepointJob={savepointJob}
        savepointTarget={savepointTarget}
        submitPending={submitPending}
        triggerSavepointPending={triggerSavepointPending}
        updatePending={updatePending}
      />
    </>
  );
}
