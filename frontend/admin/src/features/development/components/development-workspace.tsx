'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Folder,
  FolderPlus,
  Camera,
  CheckSquare,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  X,
  PanelLeftClose,
  PanelRightClose,
  Loader2,
} from 'lucide-react';
import {
  type FlinkJob,
  type FlinkJobRequest,
  type FlinkSqlPreviewRequest,
  useCancelFlinkJob,
  useDeleteFlinkJob,
  useExecuteFlinkSqlPreview,
  useListFlinkClusters,
  useListFlinkJobs,
  useSubmitFlinkJob,
  useTriggerFlinkSavepoint,
  useUpdateFlinkJob,
} from '@/lib/sdk';
import customFetch from '@/lib/custom-fetch';
import {
  useCreateVariable,
  useDeleteVariable,
  useUpdateVariable,
  useVariables,
} from '@/lib/variables';
import { Badge, Button, Field, Modal, SelectField } from '@/components/ui';
import { TableEmpty, TablePagination, TableShell, TableToolbar } from '@/components/data-display/table-shell';
import { VariablesPanel } from '@/features/development/components/variables-panel';
import { JobGroupNode } from '@/features/development/components/job-group-node';
import { JobTreeItem } from '@/features/development/components/job-tree-item';
import { LeftPanelTabs, RightPanelTabs, type DevelopmentViewMode, type LeftPanelTab, type RightPanelTab } from '@/features/development/components/panel-rails';
import {
  JarConfigPanel,
  JobInfoPanel,
  PreviewPanel,
  type PreviewData,
  SavepointsPanel,
  SettingsPanel,
  SqlEditor,
  VersionsPanel,
} from '@/features/development/components/job-editor-panels';
import { defaultSql, emptyJobForm, extractSqlSchema, formFromJob, formatSql, SQL_PREVIEW_LIMIT } from '@/features/development/lib/job-forms';
import {
  extractSqlPlaceholders,
} from '@/features/development/lib/variables';
import {
  buildGroupTree,
  CUSTOM_GROUPS_KEY,
  DEFAULT_JOB_GROUP,
  groupPathChain,
  normalizeGroupPath,
  normalizeJobs,
} from '@/features/development/lib/job-groups';
import { useAuthTokenState } from '@/hooks/use-auth-token-state';
import { getErrorMessage } from '@/lib/error-message';
import { fallbackJobs } from '@/lib/mock';
import type { ExtendedFlinkJob } from '@/types/extended';
import { toast } from 'sonner';

function jobStatusLabel(status?: string) {
  const labels: Record<string, string> = {
    CREATED: '已创建',
    PENDING: '等待中',
    RUNNING: '运行中',
    FINISHED: '已完成',
    FAILED: '失败',
    ERROR: '异常',
    CANCELED: '已取消',
    CANCELLED: '已取消',
    STOPPED: '已取消',
  };
  return status ? labels[status] ?? '未知状态' : '未知状态';
}

function jobStatusTone(status?: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (status === 'RUNNING' || status === 'FINISHED') return 'success';
  if (status === 'CREATED' || status === 'PENDING') return 'warning';
  if (status === 'FAILED' || status === 'ERROR') return 'danger';
  if (status === 'CANCELED' || status === 'CANCELLED' || status === 'STOPPED') return 'neutral';
  return 'info';
}

function jobTypeLabel(type?: string) {
  const labels: Record<string, string> = {
    SQL: 'SQL',
    JAR: 'JAR',
    PYTHON: 'Python',
  };
  return type ? labels[type] ?? '其他' : '未分类';
}

function submitTypeLabel(type?: string) {
  const labels: Record<string, string> = {
    REST: 'REST',
    SQL_GATEWAY: 'SQL Gateway',
    RUNNER: 'Runner',
  };
  return type ? labels[type] ?? '其他' : '未配置';
}

type OpsStatusFilter = 'all' | 'running' | 'abnormal' | 'created' | 'canceled' | 'finished';
type OpsTypeFilter = 'all' | 'SQL' | 'JAR' | 'PYTHON';

const opsStatusFilters: OpsStatusFilter[] = ['all', 'running', 'abnormal', 'created', 'canceled', 'finished'];
const opsTypeFilters: OpsTypeFilter[] = ['all', 'SQL', 'JAR', 'PYTHON'];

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

function opsTypeFilterLabel(filter: OpsTypeFilter) {
  if (filter === 'all') return '全部';
  return jobTypeLabel(filter);
}

export function DevelopmentWorkspace({
  viewMode,
  onViewModeChange,
}: {
  onViewModeChange: (mode: DevelopmentViewMode) => void;
  viewMode: DevelopmentViewMode;
}) {
  const hasToken = useAuthTokenState();
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [leftPanelTab, setLeftPanelTab] = useState<LeftPanelTab>('jobs');
  const [draft, setDraft] = useState<FlinkJobRequest>(emptyJobForm());
  const [jobSearch, setJobSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupParent, setNewGroupParent] = useState('');
  const [editGroupOpen, setEditGroupOpen] = useState(false);
  const [editingGroupPath, setEditingGroupPath] = useState('');
  const [editGroupName, setEditGroupName] = useState('');
  const [editGroupParent, setEditGroupParent] = useState('');
  const [customGroups, setCustomGroups] = useState<string[]>([]);
  const [newJob, setNewJob] = useState<FlinkJobRequest>(emptyJobForm());
  const [savepointJob, setSavepointJob] = useState<FlinkJob | null>(null);
  const [batchSavepointJobs, setBatchSavepointJobs] = useState<ExtendedFlinkJob[]>([]);
  const [savepointTarget, setSavepointTarget] = useState('');
  const [savepointCancel, setSavepointCancel] = useState(false);
  const [opsStatusFilter, setOpsStatusFilter] = useState<OpsStatusFilter>('all');
  const [opsFilterOpen, setOpsFilterOpen] = useState(false);
  const [opsSelectionMode, setOpsSelectionMode] = useState(false);
  const [opsKeyword, setOpsKeyword] = useState('');
  const [opsTypeFilter, setOpsTypeFilter] = useState<OpsTypeFilter>('all');
  const [opsPage, setOpsPage] = useState(1);
  const [opsPageSize, setOpsPageSize] = useState(10);
  const [selectedOpsJobIds, setSelectedOpsJobIds] = useState<number[]>([]);
  const [previewData, setPreviewData] = useState<PreviewData | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(360);
  const [settingsWidth, setSettingsWidth] = useState(380);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [settingsCollapsed, setSettingsCollapsed] = useState(false);
  const [previewHeight, setPreviewHeight] = useState(36);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('config');
  const [draggingJobId, setDraggingJobId] = useState<number | null>(null);
  const [draggingGroupKey, setDraggingGroupKey] = useState<string | null>(null);
  const [dragOverGroupKey, setDragOverGroupKey] = useState<string | null>(null);
  const [dragOverRoot, setDragOverRoot] = useState(false);
  const [jobGroupOverrides, setJobGroupOverrides] = useState<Record<number, string>>({});
  const [jobContextMenu, setJobContextMenu] = useState<{
    job: ExtendedFlinkJob;
    x: number;
    y: number;
  } | null>(null);
  const [groupContextMenu, setGroupContextMenu] = useState<{
    group: string;
    rows: ExtendedFlinkJob[];
    x: number;
    y: number;
  } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    description: string;
    onConfirm: () => Promise<void>;
    submitLabel: string;
    title: string;
  } | null>(null);

  const clusters = useListFlinkClusters(undefined, { query: { enabled: hasToken } });
  const jobs = useListFlinkJobs({ is_pager: 0, page: 1, size: 100 }, { query: { enabled: hasToken } });
  const opsJobs = useListFlinkJobs(
    {
      is_pager: 1,
      page: opsPage,
      size: opsPageSize,
      keyword: opsKeyword.trim() || undefined,
      status: opsStatusParam(opsStatusFilter),
      job_type: opsTypeFilter === 'all' ? undefined : opsTypeFilter,
    },
    { query: { enabled: hasToken && viewMode === 'ops' } },
  );
  const submitJob = useSubmitFlinkJob();
  const updateJob = useUpdateFlinkJob();
  const deleteJob = useDeleteFlinkJob();
  const cancelJob = useCancelFlinkJob();
  const triggerSavepoint = useTriggerFlinkSavepoint();
  const previewSql = useExecuteFlinkSqlPreview();
  const variables = useVariables();
  const [operatingJobIds, setOperatingJobIds] = useState<Record<number, 'run' | 'cancel' | 'savepoint' | 'delete' | boolean>>({});
  const createVariable = useCreateVariable();
  const updateVariable = useUpdateVariable();
  const deleteVariable = useDeleteVariable();

  const clusterList = useMemo(() => clusters.data?.list ?? [], [clusters.data]);
  const firstClusterId = clusterList[0]?.id;
  const baseJobs = hasToken ? normalizeJobs(jobs.data) : fallbackJobs;
  const currentJobs = useMemo(
    () => baseJobs.map((job) => (job.id && job.id in jobGroupOverrides ? { ...job, jobGroup: jobGroupOverrides[job.id] } : job)),
    [baseJobs, jobGroupOverrides],
  );
  const selectedJob = currentJobs.find((job) => job.id === selectedJobId) ?? currentJobs[0] ?? null;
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
  const clusterNameById = useMemo(() => new Map(clusterList.map((cluster) => [cluster.id, cluster.clusterName])), [clusterList]);
  const clusterAddressById = useMemo(() => new Map(clusterList.map((cluster) => [cluster.id, cluster.address])), [clusterList]);
  const saving = submitJob.isPending || updateJob.isPending;
  const isRunning = selectedJob?.status === 'RUNNING';
  const isSql = draft.jobType === 'SQL';
  const hasJobs = currentJobs.length > 0;

  // 状态驱动的智能动态轮询：仅在当前有作业处于 RUNNING 状态时，每 3 秒自动拉取一次最新状态，任务结束即停止，避免接口过度承压
  useEffect(() => {
    const hasRunningJob = baseJobs.some((job) => job.status === 'RUNNING');
    if (!hasRunningJob) return;

    const timer = setInterval(() => {
      void Promise.all([jobs.refetch(), opsJobs.refetch()]);
    }, 3000);

    return () => clearInterval(timer);
  }, [baseJobs, jobs]);

  useEffect(() => {
    try {
      const stored = JSON.parse(window.localStorage.getItem(CUSTOM_GROUPS_KEY) || '[]');
      if (!Array.isArray(stored)) return;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCustomGroups(
        stored.filter((item): item is string => typeof item === 'string').map(normalizeGroupPath).filter(Boolean),
      );
    } catch {
      setCustomGroups([]);
    }
  }, []);

  // The editor draft intentionally tracks the active row and resets preview state when selection changes.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(formFromJob(selectedJob, firstClusterId));
    setPreviewData(null);
  }, [selectedJob, firstClusterId]);

  // This keeps local optimistic group overrides aligned with the latest server snapshot.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setJobGroupOverrides((prev) => {
      const next = { ...prev };
      for (const job of baseJobs) {
        if (job.id && job.id in next && (job.jobGroup ?? '') === next[job.id]) {
          delete next[job.id];
        }
      }
      return Object.keys(next).length === Object.keys(prev).length ? prev : next;
    });
  }, [baseJobs]);

  useEffect(() => {
    if (!jobContextMenu && !groupContextMenu) return;
    const closeAllMenus = () => {
      setJobContextMenu(null);
      setGroupContextMenu(null);
    };
    window.addEventListener('click', closeAllMenus);
    window.addEventListener('scroll', closeAllMenus, true);
    return () => {
      window.removeEventListener('click', closeAllMenus);
      window.removeEventListener('scroll', closeAllMenus, true);
    };
  }, [groupContextMenu, jobContextMenu]);

  const sqlPlaceholders = useMemo(() => extractSqlPlaceholders(draft.content), [draft.content]);
  const unresolvedSqlPlaceholders = useMemo(() => {
    const defined = new Set((variables.data?.list ?? []).map((item) => item.variableName).filter(Boolean));
    return sqlPlaceholders.filter((name) => !defined.has(name));
  }, [sqlPlaceholders, variables.data?.list]);
  const sqlSchema = useMemo(() => extractSqlSchema(draft.content ?? ''), [draft.content]);

  async function startFlinkJob(id: number) {
    return customFetch<FlinkJob>(`/api/flink/jobs/${id}:start`, { method: 'POST' });
  }

  function startHorizontalResize(
    event: React.MouseEvent,
    currentWidth: number,
    onResize: (width: number) => void,
    options: { direction?: 'left' | 'right'; max: number; min: number },
  ) {
    event.preventDefault();
    const startX = event.clientX;
    const direction = options.direction ?? 'right';
    const handleMove = (moveEvent: MouseEvent) => {
      const delta = direction === 'right' ? moveEvent.clientX - startX : startX - moveEvent.clientX;
      onResize(Math.min(options.max, Math.max(options.min, currentWidth + delta)));
    };
    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  }

  function startVerticalResize(event: React.MouseEvent) {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = previewHeight;
    const handleMove = (moveEvent: MouseEvent) => {
      setPreviewHeight(Math.min(420, Math.max(36, startHeight + startY - moveEvent.clientY)));
    };
    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  }

  async function handleCreate() {
    if (!newJob.jobName?.trim()) {
      toast.error('作业名称不能为空');
      return;
    }
    if (!newJob.clusterId) {
      toast.error('请选择运行集群');
      return;
    }
    try {
      const created = await submitJob.mutateAsync({ data: newJob });
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      if (created.id) setSelectedJobId(created.id);
      setCreateOpen(false);
      toast.success(`作业「${newJob.jobName}」已创建`);
    } catch (error) {
      toast.error(getErrorMessage(error, '创建作业失败'));
    }
  }

  async function handleSave() {
    if (!selectedJob?.id) {
      toast.error('请先选择作业');
      return;
    }
    if (!draft.jobName?.trim()) {
      toast.error('作业名称不能为空');
      return;
    }
    try {
      await updateJob.mutateAsync({ id: selectedJob.id, data: draft });
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.success(`作业「${draft.jobName}」已保存`);
    } catch (error) {
      toast.error(getErrorMessage(error, '保存作业失败'));
    }
  }

  async function handleRun() {
    if (!selectedJob?.id) return;
    try {
      await handleSave();
      await startFlinkJob(selectedJob.id);
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.success(`作业「${draft.jobName}」已提交到 Flink`);
    } catch (error) {
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.error(getErrorMessage(error, '启动作业失败'));
    }
  }

  async function handleRunJob(job: FlinkJob) {
    if (!job.id) return;
    setOperatingJobIds(prev => ({ ...prev, [job.id!]: 'run' }));
    try {
      await startFlinkJob(job.id);
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.success(`作业「${job.jobName ?? job.id}」已提交到 Flink`);
    } catch (error) {
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.error(getErrorMessage(error, '启动作业失败'));
    } finally {
      setOperatingJobIds(prev => {
        const next = { ...prev };
        delete next[job.id!];
        return next;
      });
    }
  }

  async function handleBatchRunJobs(rows: ExtendedFlinkJob[]) {
    const runnable = rows.filter((job) => job.id && job.status !== 'RUNNING');
    if (!runnable.length) return;
    try {
      await Promise.all(runnable.map((job) => startFlinkJob(job.id!)));
      setSelectedOpsJobIds([]);
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.success(`已启动 ${runnable.length} 个作业`);
    } catch (error) {
      toast.error(getErrorMessage(error, '批量启动失败'));
    }
  }

  async function handleCancel() {
    if (!selectedJob?.id) return;
    setConfirmDialog({
      title: '停止 Flink 作业',
      description: `确认停止并取消运行 Flink 作业「${selectedJob.jobName}」？`,
      submitLabel: '停止作业',
      onConfirm: async () => {
        try {
          await cancelJob.mutateAsync({ id: selectedJob.id! });
          await Promise.all([jobs.refetch(), opsJobs.refetch()]);
          toast.success(`作业「${selectedJob.jobName}」已取消`);
          setConfirmDialog(null);
        } catch (error) {
          toast.error(getErrorMessage(error, '停止作业失败，请确认 Flink Job ID 已配置且集群在线'));
        }
      },
    });
  }

  async function handleCancelJob(job: FlinkJob) {
    if (!job.id) return;
    setConfirmDialog({
      title: '停止 Flink 作业',
      description: `确认停止并取消运行 Flink 作业「${job.jobName ?? job.id}」？`,
      submitLabel: '停止作业',
      onConfirm: async () => {
        setOperatingJobIds(prev => ({ ...prev, [job.id!]: 'cancel' }));
        try {
          await cancelJob.mutateAsync({ id: job.id! });
          await Promise.all([jobs.refetch(), opsJobs.refetch()]);
          toast.success(`作业「${job.jobName ?? job.id}」已取消`);
          setConfirmDialog(null);
        } catch (error) {
          toast.error(getErrorMessage(error, '停止作业失败，请确认 Flink Job ID 已配置且集群在线'));
        } finally {
          setOperatingJobIds(prev => {
            const next = { ...prev };
            delete next[job.id!];
            return next;
          });
        }
      },
    });
  }

  function handleBatchCancelJobs(rows: ExtendedFlinkJob[]) {
    const runningRows = rows.filter((job) => job.id && job.status === 'RUNNING');
    if (!runningRows.length) return;
    setConfirmDialog({
      title: '批量取消作业',
      description: `确认取消 ${runningRows.length} 个运行中的作业？`,
      submitLabel: '确认取消',
      onConfirm: async () => {
        await Promise.all(runningRows.map((job) => cancelJob.mutateAsync({ id: job.id! })));
        setSelectedOpsJobIds([]);
        await Promise.all([jobs.refetch(), opsJobs.refetch()]);
        toast.success(`已取消 ${runningRows.length} 个作业`);
      },
    });
  }

  function openBatchSavepoint(rows: ExtendedFlinkJob[]) {
    const runningRows = rows.filter((job) => job.id && job.status === 'RUNNING');
    if (!runningRows.length) return;
    setBatchSavepointJobs(runningRows);
    setSavepointJob(null);
    setSavepointTarget('');
    setSavepointCancel(false);
  }

  function handleEditJob(job: FlinkJob) {
    if (job.id) setSelectedJobId(job.id);
    onViewModeChange('develop');
  }

  async function handleDelete(job: FlinkJob) {
    if (!job.id) return;
    setConfirmDialog({
      title: '删除 Flink 作业',
      description: `确认删除 Flink 作业「${job.jobName ?? job.id}」？此操作只删除 RayFlow 内的作业配置。`,
      submitLabel: '删除作业',
      onConfirm: async () => {
        setOperatingJobIds(prev => ({ ...prev, [job.id!]: 'delete' }));
        try {
          await deleteJob.mutateAsync({ id: job.id! });
          await Promise.all([jobs.refetch(), opsJobs.refetch()]);
          if (selectedJobId === job.id) setSelectedJobId(null);
          toast.success(`作业「${job.jobName}」已删除`);
          setConfirmDialog(null);
        } catch (error) {
          toast.error(getErrorMessage(error, '删除作业失败'));
        } finally {
          setOperatingJobIds(prev => {
            const next = { ...prev };
            delete next[job.id!];
            return next;
          });
        }
      },
    });
  }

  function openCreateJob(group = '') {
    const clusterId = firstClusterId ? Number(firstClusterId) : undefined;
    setNewJob({
      ...emptyJobForm(clusterId),
      clusterId,
      content: defaultSql,
      jobGroup: group,
    });
    setCreateOpen(true);
  }

  async function handleConfirmSubmit() {
    if (!confirmDialog) return;
    await confirmDialog.onConfirm();
  }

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

  function toggleGroup(key: string) {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function handleCreateGroup() {
    const groupName = normalizeGroupPath(newGroupName);
    if (!groupName) {
      toast.error('目录名称不能为空');
      return;
    }
    if (groupName.includes('/')) {
      toast.error('目录名称不能包含 /，请通过父目录创建子目录');
      return;
    }
    const parentGroup = normalizeGroupPath(newGroupParent);
    const fullGroupName = parentGroup ? `${parentGroup}/${groupName}` : groupName;
    if (fullGroupName === DEFAULT_JOB_GROUP) {
      toast.error('该目录名称为系统保留名称');
      return;
    }
    if (customGroups.includes(fullGroupName) || jobGroups.some((group) => group.key === fullGroupName)) {
      toast.error('目录已存在');
      return;
    }
    const nextGroups = Array.from(new Set([...customGroups, parentGroup, fullGroupName].filter(Boolean))).sort((a, b) => a.localeCompare(b));
    persistCustomGroups(nextGroups);
    setCollapsedGroups((prev) => {
      const next = { ...prev };
      for (const key of groupPathChain(fullGroupName)) {
        next[key] = false;
      }
      return next;
    });
    setNewGroupName('');
    setNewGroupParent('');
    setGroupOpen(false);
  }

  function persistCustomGroups(groups: string[]) {
    setCustomGroups(groups);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(CUSTOM_GROUPS_KEY, JSON.stringify(groups));
    }
  }

  function openJobContextMenu(event: React.MouseEvent, job: ExtendedFlinkJob) {
    event.preventDefault();
    setGroupContextMenu(null);
    if (job.id) setSelectedJobId(job.id);
    setJobContextMenu({
      job,
      x: event.clientX,
      y: event.clientY,
    });
  }

  function openGroupContextMenu(event: React.MouseEvent, group: string, rows: ExtendedFlinkJob[]) {
    event.preventDefault();
    setJobContextMenu(null);
    setGroupContextMenu({
      group,
      rows,
      x: event.clientX,
      y: event.clientY,
    });
  }

  function handleCreateJobInGroup() {
    if (!groupContextMenu) return;
    const targetGroup = normalizeGroupPath(groupContextMenu.group);
    setGroupContextMenu(null);
    openCreateJob(targetGroup);
  }

  function handleCreateSubGroup() {
    if (!groupContextMenu) return;
    const targetGroup = normalizeGroupPath(groupContextMenu.group);
    setNewGroupName('');
    setNewGroupParent(targetGroup);
    setGroupContextMenu(null);
    setGroupOpen(true);
  }

  function handleOpenEditGroup() {
    if (!groupContextMenu) return;
    const sourceGroup = normalizeGroupPath(groupContextMenu.group);
    const segments = sourceGroup.split('/');
    const currentName = segments.pop() ?? sourceGroup;
    const parentGroup = segments.join('/');
    setEditingGroupPath(sourceGroup);
    setEditGroupName(currentName);
    setEditGroupParent(parentGroup);
    setGroupContextMenu(null);
    setEditGroupOpen(true);
  }

  async function moveJobToGroup(job: ExtendedFlinkJob, group: string) {
    if (!job.id) return;
    const nextGroup = group === DEFAULT_JOB_GROUP ? '' : group;
    if ((job.jobGroup ?? '') === nextGroup) return;
    try {
      await updateJob.mutateAsync({
        id: job.id,
        data: {
          ...formFromJob(job, firstClusterId),
          jobGroup: nextGroup,
        },
      });
      setJobGroupOverrides((prev) => ({ ...prev, [job.id!]: nextGroup }));
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.success(`作业「${job.jobName}」已移动到「${nextGroup || '根目录'}」`);
    } catch (error) {
      toast.error(getErrorMessage(error, '移动作业失败'));
    } finally {
      setDraggingJobId(null);
      setDraggingGroupKey(null);
      setDragOverGroupKey(null);
      setDragOverRoot(false);
    }
  }

  async function moveGroupToGroup(sourceGroup: string, targetGroup: string) {
    const normalizedSource = normalizeGroupPath(sourceGroup);
    const normalizedTarget = normalizeGroupPath(targetGroup);
    if (!normalizedSource || !normalizedTarget || normalizedSource === normalizedTarget) {
      setDraggingJobId(null);
      setDraggingGroupKey(null);
      setDragOverGroupKey(null);
      setDragOverRoot(false);
      return;
    }
    if (normalizedTarget.startsWith(`${normalizedSource}/`)) {
      toast.error('不能将目录移动到自己的子目录中');
      setDraggingJobId(null);
      setDraggingGroupKey(null);
      setDragOverGroupKey(null);
      setDragOverRoot(false);
      return;
    }

    const groupName = normalizedSource.split('/').pop() ?? normalizedSource;
    const destinationRoot = `${normalizedTarget}/${groupName}`;
    const conflictingGroup = customGroups.some(
      (group) => group !== normalizedSource && group !== normalizedTarget && (group === destinationRoot || group.startsWith(`${destinationRoot}/`)),
    );
    if (conflictingGroup || currentJobs.some((job) => normalizeGroupPath(job.jobGroup) === destinationRoot)) {
      toast.error('目标目录下已存在同名目录');
      setDraggingJobId(null);
      setDraggingGroupKey(null);
      setDragOverGroupKey(null);
      setDragOverRoot(false);
      return;
    }

    const remapPath = (value?: string) => {
      const normalized = normalizeGroupPath(value);
      if (!normalized) return normalized;
      if (normalized === normalizedSource) return destinationRoot;
      if (normalized.startsWith(`${normalizedSource}/`)) {
        return `${destinationRoot}${normalized.slice(normalizedSource.length)}`;
      }
      return normalized;
    };

    const affectedJobs = currentJobs.filter((job) => {
      const group = normalizeGroupPath(job.jobGroup);
      return group === normalizedSource || group.startsWith(`${normalizedSource}/`);
    });

    try {
      await Promise.all(
        affectedJobs
          .filter((job) => job.id)
          .map((job) =>
            updateJob.mutateAsync({
              id: job.id!,
              data: {
                ...formFromJob(job, firstClusterId),
                jobGroup: remapPath(job.jobGroup),
              },
            }),
          ),
      );

      setJobGroupOverrides((prev) => {
        const next = { ...prev };
        for (const job of affectedJobs) {
          if (!job.id) continue;
          next[job.id] = remapPath(job.jobGroup);
        }
        return next;
      });

      persistCustomGroups(
        Array.from(
          new Set(
            customGroups
              .map((group) => remapPath(group))
              .filter(Boolean),
          ),
        ).sort((a, b) => a.localeCompare(b)),
      );

      setCollapsedGroups((prev) => {
        const next: Record<string, boolean> = {};
        for (const [key, value] of Object.entries(prev)) {
          const remapped = remapPath(key);
          if (remapped) next[remapped] = value;
        }
        next[normalizedTarget] = false;
        next[destinationRoot] = false;
        return next;
      });

      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.success(`目录「${groupName}」已移动到「${normalizedTarget}」`);
    } catch (error) {
      toast.error(getErrorMessage(error, '移动目录失败'));
    } finally {
      setDraggingJobId(null);
      setDraggingGroupKey(null);
      setDragOverGroupKey(null);
      setDragOverRoot(false);
    }
  }

  async function moveGroupToRoot(sourceGroup: string) {
    const normalizedSource = normalizeGroupPath(sourceGroup);
    if (!normalizedSource || !normalizedSource.includes('/')) {
      setDraggingJobId(null);
      setDraggingGroupKey(null);
      setDragOverGroupKey(null);
      setDragOverRoot(false);
      return;
    }

    const groupName = normalizedSource.split('/').pop() ?? normalizedSource;
    const destinationRoot = groupName;
    const allGroups = new Set(jobGroups.map((group) => group.key).concat(customGroups));
    const hasConflict = Array.from(allGroups).some((group) => {
      if (group === normalizedSource || group.startsWith(`${normalizedSource}/`)) return false;
      return group === destinationRoot || group.startsWith(`${destinationRoot}/`);
    });
    if (hasConflict) {
      toast.error('根目录已存在同名目录');
      setDraggingJobId(null);
      setDraggingGroupKey(null);
      setDragOverGroupKey(null);
      setDragOverRoot(false);
      return;
    }

    const remapPath = (value?: string) => {
      const normalized = normalizeGroupPath(value);
      if (!normalized) return normalized;
      if (normalized === normalizedSource) return destinationRoot;
      if (normalized.startsWith(`${normalizedSource}/`)) {
        return `${destinationRoot}${normalized.slice(normalizedSource.length)}`;
      }
      return normalized;
    };

    const affectedJobs = currentJobs.filter((job) => {
      const group = normalizeGroupPath(job.jobGroup);
      return group === normalizedSource || group.startsWith(`${normalizedSource}/`);
    });

    try {
      await Promise.all(
        affectedJobs
          .filter((job) => job.id)
          .map((job) =>
            updateJob.mutateAsync({
              id: job.id!,
              data: {
                ...formFromJob(job, firstClusterId),
                jobGroup: remapPath(job.jobGroup),
              },
            }),
          ),
      );

      setJobGroupOverrides((prev) => {
        const next = { ...prev };
        for (const job of affectedJobs) {
          if (!job.id) continue;
          next[job.id] = remapPath(job.jobGroup);
        }
        return next;
      });

      persistCustomGroups(
        Array.from(
          new Set(
            customGroups
              .map((group) => remapPath(group))
              .filter(Boolean),
          ),
        ).sort((a, b) => a.localeCompare(b)),
      );

      setCollapsedGroups((prev) => {
        const next: Record<string, boolean> = {};
        for (const [key, value] of Object.entries(prev)) {
          const remapped = remapPath(key);
          if (remapped) next[remapped] = value;
        }
        next[destinationRoot] = false;
        return next;
      });

      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.success(`目录「${groupName}」已移动到根目录`);
    } catch (error) {
      toast.error(getErrorMessage(error, '移动目录失败'));
    } finally {
      setDraggingJobId(null);
      setDraggingGroupKey(null);
      setDragOverGroupKey(null);
      setDragOverRoot(false);
    }
  }

  async function handleEditGroup() {
    const sourceGroup = normalizeGroupPath(editingGroupPath);
    const nextGroupName = normalizeGroupPath(editGroupName);
    if (!sourceGroup) {
      toast.error('未找到要编辑的目录');
      return;
    }
    if (!nextGroupName) {
      toast.error('目录名称不能为空');
      return;
    }
    if (nextGroupName.includes('/')) {
      toast.error('目录名称不能包含 /，请通过上级目录调整层级');
      return;
    }

    const nextParentGroup = normalizeGroupPath(editGroupParent);
    if (nextParentGroup === sourceGroup || nextParentGroup.startsWith(`${sourceGroup}/`)) {
      toast.error('不能将目录移动到自己或自己的子目录中');
      return;
    }

    const targetGroup = nextParentGroup ? `${nextParentGroup}/${nextGroupName}` : nextGroupName;
    if (targetGroup === DEFAULT_JOB_GROUP) {
      toast.error('该目录名称为系统保留名称');
      return;
    }
    if (targetGroup === sourceGroup) {
      setEditGroupOpen(false);
      return;
    }

    const allGroups = new Set(jobGroups.map((group) => group.key).concat(customGroups));
    const hasConflict = Array.from(allGroups).some((group) => {
      if (group === sourceGroup || group.startsWith(`${sourceGroup}/`)) return false;
      return group === targetGroup || group.startsWith(`${targetGroup}/`);
    });
    if (hasConflict) {
      toast.error('目标位置已存在同名目录');
      return;
    }

    const remapPath = (value?: string) => {
      const normalized = normalizeGroupPath(value);
      if (!normalized) return normalized;
      if (normalized === sourceGroup) return targetGroup;
      if (normalized.startsWith(`${sourceGroup}/`)) {
        return `${targetGroup}${normalized.slice(sourceGroup.length)}`;
      }
      return normalized;
    };

    const affectedJobs = currentJobs.filter((job) => {
      const group = normalizeGroupPath(job.jobGroup);
      return group === sourceGroup || group.startsWith(`${sourceGroup}/`);
    });

    try {
      await Promise.all(
        affectedJobs
          .filter((job) => job.id)
          .map((job) =>
            updateJob.mutateAsync({
              id: job.id!,
              data: {
                ...formFromJob(job, firstClusterId),
                jobGroup: remapPath(job.jobGroup),
              },
            }),
          ),
      );

      setJobGroupOverrides((prev) => {
        const next = { ...prev };
        for (const job of affectedJobs) {
          if (!job.id) continue;
          next[job.id] = remapPath(job.jobGroup);
        }
        return next;
      });

      persistCustomGroups(
        Array.from(
          new Set(
            customGroups
              .map((group) => remapPath(group))
              .filter(Boolean),
          ),
        ).sort((a, b) => a.localeCompare(b)),
      );

      setCollapsedGroups((prev) => {
        const next: Record<string, boolean> = {};
        for (const [key, value] of Object.entries(prev)) {
          const remapped = remapPath(key);
          if (remapped) next[remapped] = value;
        }
        for (const key of groupPathChain(targetGroup)) {
          next[key] = false;
        }
        return next;
      });

      setEditGroupOpen(false);
      setEditingGroupPath('');
      setEditGroupName('');
      setEditGroupParent('');
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.success('目录已更新');
    } catch (error) {
      toast.error(getErrorMessage(error, '更新目录失败'));
    }
  }

  function handleGroupDrop(event: React.DragEvent, group: string) {
    event.preventDefault();
    event.stopPropagation();
    const groupKey = event.dataTransfer.getData('application/x-rayflow-group');
    if (groupKey || draggingGroupKey) {
      void moveGroupToGroup(groupKey || draggingGroupKey || '', group);
      return;
    }
    const jobId = Number(event.dataTransfer.getData('text/plain') || draggingJobId);
    const job = currentJobs.find((item) => item.id === jobId);
    if (!job) {
      setDraggingJobId(null);
      setDraggingGroupKey(null);
      setDragOverGroupKey(null);
      return;
    }
    void moveJobToGroup(job, group);
  }

  function handleRootDrop(event: React.DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    const groupKey = event.dataTransfer.getData('application/x-rayflow-group');
    if (groupKey || draggingGroupKey) {
      void moveGroupToRoot(groupKey || draggingGroupKey || '');
      return;
    }
    const jobId = Number(event.dataTransfer.getData('text/plain') || draggingJobId);
    const job = currentJobs.find((item) => item.id === jobId);
    if (!job) {
      setDraggingJobId(null);
      setDraggingGroupKey(null);
      setDragOverGroupKey(null);
      setDragOverRoot(false);
      return;
    }
    void moveJobToGroup(job, '');
  }

  function handleContextDelete() {
    if (!jobContextMenu) return;
    const { job } = jobContextMenu;
    setJobContextMenu(null);
    if (job.status === 'RUNNING') {
      toast.error('运行中的作业请先停止后再删除');
      return;
    }
    void handleDelete(job);
  }

  function handleDeleteGroup() {
    if (!groupContextMenu) return;
    const { group, rows } = groupContextMenu;
    setGroupContextMenu(null);
    if (group === DEFAULT_JOB_GROUP) {
      toast.error('未分组目录不能删除');
      return;
    }
    setConfirmDialog({
      title: '删除作业目录',
      description: rows.length
        ? `确认删除目录「${group}」及其子目录？目录内 ${rows.length} 个作业也会一起删除。`
        : `确认删除空目录「${group}」？`,
      submitLabel: '删除目录',
      onConfirm: async () => {
        try {
          const deletableRows = rows.filter((job) => job.id);
          await Promise.all(
            deletableRows.map((job) => deleteJob.mutateAsync({ id: job.id! })),
          );
          setJobGroupOverrides((prev) => {
            const next = { ...prev };
            for (const job of deletableRows) {
              if (job.id) delete next[job.id];
            }
            return next;
          });
          persistCustomGroups(customGroups.filter((item) => item !== group && !item.startsWith(`${group}/`)));
          setCollapsedGroups((prev) => {
            const next = { ...prev };
            for (const key of Object.keys(next)) {
              if (key === group || key.startsWith(`${group}/`)) delete next[key];
            }
            return next;
          });
          if (selectedJobId && deletableRows.some((job) => job.id === selectedJobId)) {
            setSelectedJobId(null);
          }
          await Promise.all([jobs.refetch(), opsJobs.refetch()]);
          toast.success(rows.length ? `目录「${group}」及 ${rows.length} 个作业已删除` : `目录「${group}」已删除`);
          setConfirmDialog(null);
        } catch (error) {
          toast.error(getErrorMessage(error, '删除目录失败'));
        }
      },
    });
  }

  async function handlePreview() {
    if (!draft.clusterId) {
      toast.error('请先选择运行集群');
      return;
    }
    if (!draft.content?.trim()) {
      toast.error('请输入 SQL 内容');
      return;
    }
    if (previewHeight < 140) {
      setPreviewHeight(224);
    }
    setPreviewLoading(true);
    setPreviewData(null);
    try {
      const res = await previewSql.mutateAsync({
        data: {
          clusterId: draft.clusterId,
          sql: draft.content,
          jobName: draft.jobName,
          limit: SQL_PREVIEW_LIMIT,
        } as FlinkSqlPreviewRequest & { jobName?: string },
      });
      setPreviewData({
        previewType: res?.previewType,
        message: res?.message,
        truncated: res?.truncated,
        columns: res?.columns ?? [],
        data: res?.data ?? [],
      });
    } catch (error) {
      toast.error(getErrorMessage(error, 'SQL 查询执行失败'));
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleTriggerSavepoint() {
    const targetJobs = (batchSavepointJobs.length ? batchSavepointJobs : savepointJob ? [savepointJob] : [])
      .filter((job) => job.id);
    if (!targetJobs.length) return;
    setOperatingJobIds(prev => {
      const next = { ...prev };
      targetJobs.forEach(job => { next[job.id!] = 'savepoint'; });
      return next;
    });
    try {
      await Promise.all(targetJobs.map((job) => triggerSavepoint.mutateAsync({
        id: job.id!,
        data: {
          targetDirectory: savepointTarget.trim() || undefined,
          cancelJob: savepointCancel,
        },
      })));
      setSavepointJob(null);
      setBatchSavepointJobs([]);
      setSelectedOpsJobIds([]);
      setSavepointTarget('');
      setSavepointCancel(false);
      await Promise.all([jobs.refetch(), opsJobs.refetch()]);
      toast.success(targetJobs.length > 1 ? `已触发 ${targetJobs.length} 个 Savepoint` : 'Savepoint 触发成功');
    } catch (error) {
      toast.error(getErrorMessage(error, '触发 Savepoint 失败'));
    } finally {
      setOperatingJobIds(prev => {
        const next = { ...prev };
        targetJobs.forEach(job => { delete next[job.id!]; });
        return next;
      });
    }
  }

  async function handleRefreshJobs() {
    try {
      await Promise.all([jobs.refetch(), opsJobs.refetch(), clusters.refetch()]);
    } catch (error) {
      toast.error(getErrorMessage(error, '刷新失败'));
    }
  }

  function handleOpsFilterToggle() {
    setOpsFilterOpen((current) => !current);
  }

  function handleOpsSelectionModeChange(enabled: boolean) {
    setOpsSelectionMode(enabled);
    setSelectedOpsJobIds([]);
  }

  function handleOpsFilterChange(filter: string) {
    setOpsStatusFilter(filter as OpsStatusFilter);
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  function handleOpsTypeFilterChange(filter: string) {
    setOpsTypeFilter(filter as OpsTypeFilter);
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  function handleOpsSearchChange(value: string) {
    setOpsKeyword(value);
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  function handleOpsClearFilters() {
    setOpsKeyword('');
    setOpsStatusFilter('all');
    setOpsTypeFilter('all');
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  async function handleCreateVariable(draftValue: { description: string; name: string; value: string }) {
    try {
      await createVariable.mutateAsync({
        data: {
          variableName: draftValue.name.trim(),
          variableValue: draftValue.value,
          description: draftValue.description.trim() || undefined,
        },
      });
      toast.success(`变量「${draftValue.name.trim()}」已创建`);
    } catch (error) {
      toast.error(getErrorMessage(error, '创建变量失败'));
      throw error;
    }
  }

  async function handleUpdateVariable(id: number, draftValue: { description: string; name: string; value: string }) {
    try {
      await updateVariable.mutateAsync({
        id,
        data: {
          variableName: draftValue.name.trim(),
          variableValue: draftValue.value,
          description: draftValue.description.trim() || undefined,
        },
      });
      toast.success(`变量「${draftValue.name.trim()}」已保存`);
    } catch (error) {
      toast.error(getErrorMessage(error, '保存变量失败'));
      throw error;
    }
  }

  async function handleDeleteVariable(id: number) {
    try {
      await deleteVariable.mutateAsync({ id });
      toast.success('变量已删除');
    } catch (error) {
      toast.error(getErrorMessage(error, '删除变量失败'));
      throw error;
    }
  }

  function toggleSidebar() {
    setSidebarCollapsed((prev) => !prev);
  }

  function toggleSettingsPanel() {
    setSettingsCollapsed((prev) => !prev);
  }

  return (
    <>
      <div className="flex h-[calc(100vh-112px)] min-h-[720px] overflow-hidden rounded-lg border border-border-subtle bg-white shadow-card max-lg:h-[760px]">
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
            onOpsClearFilters={handleOpsClearFilters}
            onOpsFilterChange={handleOpsFilterChange}
            onOpsSelectionModeChange={handleOpsSelectionModeChange}
            onModeChange={(mode) => {
              setOpsFilterOpen(false);
              setOpsSelectionMode(false);
              setSelectedOpsJobIds([]);
              onViewModeChange(mode);
            }}
            onOpsFilterToggle={handleOpsFilterToggle}
            onOpsSearchChange={handleOpsSearchChange}
            onOpsTypeFilterChange={handleOpsTypeFilterChange}
            onRefresh={() => void handleRefreshJobs()}
            onToggle={toggleSidebar}
            opsFilterOpen={opsFilterOpen}
            opsFilterActive={opsStatusFilter !== 'all' || opsTypeFilter !== 'all' || Boolean(opsKeyword.trim())}
            opsFilterLabel={opsStatusFilterLabel(opsStatusFilter)}
            opsFilterOptions={opsFilterOptions}
            opsFilterValue={opsStatusFilter}
            opsSearch={opsKeyword}
            opsSelectionMode={opsSelectionMode}
            opsTypeFilterOptions={opsTypeFilterOptions}
            opsTypeFilterValue={opsTypeFilter}
            refreshing={jobs.isFetching || clusters.isFetching}
            viewMode={viewMode}
          />
          {!sidebarCollapsed && viewMode === 'develop' && leftPanelTab === 'jobs' && (
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex h-14 items-center justify-between gap-2.5 border-b border-slate-200 bg-white px-3.5 shrink-0">
                <div className="flex h-9 min-w-[180px] flex-1 items-center gap-1.5 rounded-lg border border-slate-200 bg-zinc-50/80 px-2.5">
                  <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <input
                    value={jobSearch}
                    onChange={(event) => setJobSearch(event.target.value)}
                    placeholder="搜索作业..."
                    className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400"
                  />
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button 
                    onClick={() => void handleRefreshJobs()}
                    className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white p-0 hover:bg-slate-50 text-slate-650 active:scale-95 transition-all shadow-sm" 
                    title="刷新"
                    disabled={jobs.isFetching || clusters.isFetching}
                  >
                    <RefreshCw className={`h-4 w-4 ${(jobs.isFetching || clusters.isFetching) ? 'animate-spin' : ''}`} />
                  </Button>
                  <Button 
                    onClick={() => setGroupOpen(true)} 
                    className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white p-0 hover:bg-slate-50 text-slate-650 active:scale-95 transition-all shadow-sm" 
                    title="新建目录"
                  >
                    <FolderPlus className="h-4 w-4" />
                  </Button>
                  <Button 
                    onClick={() => openCreateJob()} 
                    className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 bg-white p-0 hover:bg-slate-50 text-slate-650 active:scale-95 transition-all shadow-sm" 
                    title="新建作业"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-2">
                {groupTree.length === 0 && ungroupedJobs.length === 0 ? (
                  <div className="flex h-48 flex-col items-center justify-center text-center text-slate-400 p-4 select-none animate-in fade-in-50 duration-200">
                    <Search className="h-6 w-6 text-slate-300 mb-2 stroke-[1.5]" />
                    <span className="text-xs font-semibold">未找到匹配作业</span>
                    <span className="text-[10px] text-slate-400 mt-1">请尝试更换搜索词，或新建作业</span>
                  </div>
                ) : (
                  <>
                    <div
                      className={`mb-3 rounded-lg border border-dashed px-3 py-2 text-xs font-semibold transition ${
                        dragOverRoot
                          ? 'border-primary bg-primary/5 text-primary'
                          : draggingJobId || draggingGroupKey
                            ? 'border-slate-300 bg-white text-slate-500'
                            : 'border-slate-200 bg-zinc-50/70 text-slate-400'
                      }`}
                      onDragOver={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (draggingJobId || draggingGroupKey) {
                          setDragOverGroupKey(null);
                          setDragOverRoot(true);
                        }
                      }}
                      onDragLeave={(event) => {
                        event.stopPropagation();
                        const related = event.relatedTarget as Node | null;
                        if (!related || !event.currentTarget.contains(related)) {
                          setDragOverRoot(false);
                        }
                      }}
                      onDrop={handleRootDrop}
                    >
                      根目录
                    </div>
                    {ungroupedJobs.length > 0 && (
                      <div className="mb-3 space-y-1">
                        {ungroupedJobs.map((job) => (
                          <JobTreeItem
                            key={job.id ?? job.jobName}
                            active={job.id === selectedJob?.id}
                            job={job}
                            level={0}
                            onContextMenu={openJobContextMenu}
                            onDragEnd={() => {
                              setDraggingJobId(null);
                              setDragOverRoot(false);
                            }}
                            onDragStart={(event, targetJob) => {
                              if (!targetJob.id) return;
                              setDraggingJobId(targetJob.id);
                              setDragOverGroupKey(null);
                              setDragOverRoot(false);
                              event.dataTransfer.effectAllowed = 'move';
                              event.dataTransfer.setData('text/plain', String(targetJob.id));
                            }}
                            onSelect={(targetJob) => targetJob.id && setSelectedJobId(targetJob.id)}
                          />
                        ))}
                      </div>
                    )}
                    {groupTree.map((group) => (
                      <JobGroupNode
                        key={group.key}
                        collapsedGroups={collapsedGroups}
                        dragOverGroupKey={dragOverGroupKey}
                        draggingJobId={draggingJobId}
                        draggingGroupKey={draggingGroupKey}
                        node={group}
                        selectedJobId={selectedJob?.id}
                        onDragLeaveGroup={(groupKey) => {
                          setDragOverGroupKey((prev) => (prev === groupKey ? null : prev));
                        }}
                        onDragOverGroup={(groupKey) => {
                          if (draggingJobId || draggingGroupKey) setDragOverGroupKey(groupKey);
                        }}
                        onGroupDragEnd={() => {
                          setDraggingGroupKey(null);
                          setDragOverGroupKey(null);
                          setDragOverRoot(false);
                        }}
                        onGroupDragStart={(event, groupKey) => {
                          setDraggingGroupKey(groupKey);
                          setDraggingJobId(null);
                          setDragOverGroupKey(null);
                          setDragOverRoot(false);
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('application/x-rayflow-group', groupKey);
                        }}
                        onDrop={handleGroupDrop}
                        onJobContextMenu={openJobContextMenu}
                        onJobSelect={(job) => job.id && setSelectedJobId(job.id)}
                        onGroupContextMenu={openGroupContextMenu}
                        onToggle={toggleGroup}
                        onDragEnd={() => setDraggingJobId(null)}
                        onDragStart={(event, job) => {
                          if (!job.id) return;
                          setDraggingJobId(job.id);
                          setDragOverGroupKey(null);
                          setDragOverRoot(false);
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('text/plain', String(job.id));
                        }}
                      />
                    ))}
                  </>
                )}
              </div>
            </div>
          )}
          {!sidebarCollapsed && viewMode === 'develop' && leftPanelTab === 'variables' && (
            <div className="flex min-w-0 flex-1 flex-col">
              <VariablesPanel
                currentPlaceholders={sqlPlaceholders}
                deleting={deleteVariable.isPending}
                isLoading={variables.isLoading}
                onCreate={handleCreateVariable}
                onDelete={handleDeleteVariable}
                onUpdate={handleUpdateVariable}
                variables={variables.data?.list ?? []}
              />
            </div>
          )}
        </aside>
        {!sidebarCollapsed && viewMode === 'develop' && (
          <div
            role="separator"
            aria-orientation="vertical"
            title="拖动调整作业导航宽度"
            onMouseDown={(event) => startHorizontalResize(event, sidebarWidth, setSidebarWidth, { min: 320, max: 560 })}
            className="group relative z-10 w-1 shrink-0 cursor-col-resize bg-slate-100 transition hover:bg-primary/20"
          >
            <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-slate-300 group-hover:bg-primary" />
          </div>
        )}

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {!hasJobs ? (
            <section className="flex min-h-0 flex-1 items-center justify-center bg-zinc-50/60 p-8">
              <div className="flex max-w-md flex-col items-center text-center">
                <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200 bg-white shadow-sm">
                  <Folder className="h-7 w-7 text-slate-300" />
                </div>
                <h2 className="text-base font-semibold text-slate-900">还没有作业</h2>
                <p className="mt-2 text-sm leading-6 text-slate-500">
                  先创建一个 SQL 或 JAR 作业，再进入编辑器、预览结果和配置面板继续开发。
                </p>
                <div className="mt-6 flex items-center gap-2">
                  <Button onClick={() => setGroupOpen(true)} type="button">
                    <FolderPlus className="h-4 w-4" />
                    新建目录
                  </Button>
                  <Button onClick={() => openCreateJob()} type="button" variant="primary">
                    <Plus className="h-4 w-4" />
                    新建作业
                  </Button>
                </div>
              </div>
            </section>
          ) : viewMode === 'ops' ? (
            <JobOpsView
              clusterNameById={clusterNameById}
              clusterAddressById={clusterAddressById}
              jobs={opsRows}
              keyword={opsKeyword}
              loading={opsJobs.isLoading || opsJobs.isFetching}
              operatingJobIds={operatingJobIds}
              onCancel={handleCancelJob}
              onDelete={handleDelete}
              onEdit={handleEditJob}
              onBatchCancel={handleBatchCancelJobs}
              onBatchRun={handleBatchRunJobs}
              onBatchSavepoint={openBatchSavepoint}
              onKeywordChange={handleOpsSearchChange}
              onRun={handleRunJob}
              onSavepoint={(job) => {
                setBatchSavepointJobs([]);
                setSavepointJob(job);
              }}
              onPageChange={(nextPage) => {
                setSelectedOpsJobIds([]);
                setOpsPage(nextPage);
              }}
              onPageSizeChange={(nextSize) => {
                setSelectedOpsJobIds([]);
                setOpsPage(1);
                setOpsPageSize(nextSize);
              }}
              page={opsPage}
              pageCount={opsPageCount}
              pageSize={opsPageSize}
              selectionMode={opsSelectionMode}
              selectedJobIds={selectedOpsJobIds}
              selectedJobId={selectedJob?.id}
              selectedJobs={selectedOpsJobs}
              onSelectedJobIdsChange={setSelectedOpsJobIds}
              onSelectionModeChange={handleOpsSelectionModeChange}
              totalJobs={opsTotal}
            />
          ) : (
            <div
              className="grid min-h-0 flex-1 bg-zinc-50/60"
              style={{ gridTemplateColumns: settingsCollapsed ? 'minmax(0, 1fr) 56px' : `minmax(0, 1fr) 5px ${settingsWidth}px` }}
            >
              <section
                className="grid min-h-0 min-w-0 bg-white"
                style={{ gridTemplateRows: isSql && previewHeight >= 36 ? `minmax(0, 1fr) ${previewHeight}px` : 'minmax(0, 1fr)' }}
              >
                <div className="min-h-0 min-w-0">
                  {isSql ? (
                    <SqlEditor
                      content={draft.content ?? ''}
                      placeholders={sqlPlaceholders}
                      unresolvedPlaceholders={unresolvedSqlPlaceholders}
                      sqlSchema={sqlSchema}
                      onChange={(content: string) => setDraft({ ...draft, content })}
                      onFormat={handleFormatSql}
                      onQuery={handlePreview}
                      onRun={handleRun}
                      onSave={handleSave}
                      onCancel={handleCancel}
                      queryDisabled={!selectedJob || previewLoading}
                      runDisabled={!selectedJob || saving}
                      saveDisabled={!selectedJob || saving}
                      cancelDisabled={cancelJob.isPending}
                      jobName={draft.jobName || '未命名作业'}
                      jobDescription={draft.description || selectedJob?.description || ''}
                      status={selectedJob?.status}
                    />
                  ) : (
                    <JarConfigPanel
                      draft={draft}
                      onChange={setDraft}
                      onSave={handleSave}
                      onRun={handleRun}
                      onCancel={handleCancel}
                      runDisabled={!selectedJob || saving}
                      saveDisabled={!selectedJob || saving}
                      cancelDisabled={cancelJob.isPending}
                      clusterName={draft.clusterId ? clusterNameById.get(draft.clusterId) : undefined}
                      status={selectedJob?.status}
                    />
                  )}
                </div>
                {isSql && previewHeight >= 36 && (
                  <PreviewPanel
                    data={previewData}
                    loading={previewLoading}
                    onClear={() => setPreviewData(null)}
                    onResizeStart={startVerticalResize}
                    onCollapse={() => setPreviewHeight(36)}
                    onExpand={() => setPreviewHeight(224)}
                    isCollapsed={previewHeight <= 36}
                  />
                )}
              </section>

              {!settingsCollapsed && (
                <div
                  role="separator"
                  aria-orientation="vertical"
                  title="拖动调整配置面板宽度"
                  onMouseDown={(event) => startHorizontalResize(event, settingsWidth, setSettingsWidth, { direction: 'left', min: 320, max: 560 })}
                  className="group relative cursor-col-resize bg-slate-100 transition hover:bg-primary/20"
                >
                  <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-slate-300 group-hover:bg-primary" />
                </div>
              )}

              <aside
                className="flex min-h-0 border-l border-slate-200 bg-zinc-50/50"
                style={{ width: settingsCollapsed ? 56 : settingsWidth }}
              >
                {!settingsCollapsed && (
                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50/50 backdrop-blur-sm px-3">
                      <div className="text-xs font-semibold text-slate-500">
                        {rightPanelTab === 'config' && '作业配置'}
                        {rightPanelTab === 'versions' && '历史版本'}
                        {rightPanelTab === 'savepoints' && '保存点'}
                        {rightPanelTab === 'info' && '作业信息'}
                      </div>
                      <Button
                        onClick={toggleSettingsPanel}
                        className="h-7 w-7 shrink-0 rounded-lg border border-slate-200 bg-white p-0 hover:bg-slate-50 text-slate-650 active:scale-95 transition-all shadow-sm flex items-center justify-center"
                        title="收起配置面板"
                      >
                        <PanelRightClose className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <div className="flex-1 min-h-0 overflow-y-auto p-4">
                      {rightPanelTab === 'config' && (
                        <SettingsPanel draft={draft} clusterList={clusterList} groupOptions={groupOptions} onChange={setDraft} />
                      )}
                      {rightPanelTab === 'versions' && (
                        <VersionsPanel job={selectedJob} draft={draft} />
                      )}
                      {rightPanelTab === 'savepoints' && (
                        <SavepointsPanel
                          isRunning={isRunning}
                          job={selectedJob}
                          onTrigger={() => selectedJob && setSavepointJob(selectedJob)}
                          clusterAddress={selectedJob?.clusterId ? clusterAddressById.get(selectedJob.clusterId) : undefined}
                        />
                      )}
                      {rightPanelTab === 'info' && (
                        <JobInfoPanel
                          job={selectedJob}
                          clusterAddress={selectedJob?.clusterId ? clusterAddressById.get(selectedJob.clusterId) : undefined}
                        />
                      )}
                    </div>
                  </div>
                )}
                <RightPanelTabs activeTab={rightPanelTab} collapsed={settingsCollapsed} onChange={(tab) => {
                  setRightPanelTab(tab);
                  if (settingsCollapsed) setSettingsCollapsed(false);
                }} onToggle={toggleSettingsPanel} />
              </aside>
            </div>
          )}
        </main>
      </div>

      {jobContextMenu && (
        <div
          className="fixed z-[60] w-44 overflow-hidden rounded-lg border border-border-subtle bg-white p-1.5 shadow-[var(--shadow-card-hover)]"
          style={{ left: jobContextMenu.x, top: jobContextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            onClick={handleContextDelete}
            disabled={jobContextMenu.job.status === 'RUNNING'}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
          >
            <Trash2 className="h-3.5 w-3.5" />
            删除作业
          </button>
          {jobContextMenu.job.status === 'RUNNING' && (
            <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400">运行中作业需先停止</div>
          )}
        </div>
      )}

      {groupContextMenu && (
        <div
          className="fixed z-[60] w-44 overflow-hidden rounded-lg border border-border-subtle bg-white p-1.5 shadow-[var(--shadow-card-hover)]"
          style={{ left: groupContextMenu.x, top: groupContextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            onClick={handleCreateSubGroup}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-foreground transition hover:bg-zinc-50"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            新建目录
          </button>
          <button
            type="button"
            onClick={handleCreateJobInGroup}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-foreground transition hover:bg-zinc-50"
          >
            <Plus className="h-3.5 w-3.5" />
            新建作业
          </button>
          <button
            type="button"
            onClick={handleOpenEditGroup}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-foreground transition hover:bg-zinc-50"
          >
            <Folder className="h-3.5 w-3.5" />
            编辑目录
          </button>
          <button
            type="button"
            onClick={handleDeleteGroup}
            disabled={groupContextMenu.group === DEFAULT_JOB_GROUP}
            className="mt-1 flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:text-muted-foreground/30 disabled:hover:bg-transparent"
          >
            <Trash2 className="h-3.5 w-3.5" />
            删除目录
          </button>
          {groupContextMenu.rows.length > 0 && groupContextMenu.group !== DEFAULT_JOB_GROUP && (
            <div className="px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground">目录内作业会一起删除</div>
          )}
        </div>
      )}

      <Modal
        onOpenChange={setCreateOpen}
        open={createOpen}
        submitLabel="创建"
        title="新建 Flink 作业"
        onSubmit={handleCreate}
        disabled={submitJob.isPending}
      >
        <div className="grid gap-3">
          <Field
            label="作业名称"
            placeholder="flink-sql-demo"
            value={newJob.jobName ?? ''}
            onChange={(event) => setNewJob({ ...newJob, jobName: event.target.value })}
          />
          <SelectField
            label="所属目录"
            value={newJob.jobGroup || ''}
            onValueChange={(value) => setNewJob({ ...newJob, jobGroup: value })}
            options={[
              { label: '未分组', value: '' },
              ...groupOptions.map((group) => ({ label: group, value: group })),
            ]}
          />
          <Field
            label="描述"
            placeholder="说明这个 Flink 作业的用途"
            value={newJob.description ?? ''}
            onChange={(event) => setNewJob({ ...newJob, description: event.target.value })}
          />
          <SelectField
            label="作业类型"
            value={newJob.jobType}
            onValueChange={(value) => setNewJob({ ...newJob, jobType: value })}
            options={[
              { label: 'SQL', value: 'SQL' },
              { label: 'JAR', value: 'JAR' },
            ]}
          />
          <SelectField
            label="运行集群"
            value={String(newJob.clusterId ?? '')}
            onValueChange={(value) => setNewJob({ ...newJob, clusterId: Number(value) || undefined })}
            options={[
              { label: '选择运行集群', value: '' },
              ...clusterList.map((cluster) => ({ label: cluster.clusterName ?? '-', value: String(cluster.id ?? '') })),
            ]}
          />
        </div>
      </Modal>

      <Modal
        onOpenChange={(open) => {
          setEditGroupOpen(open);
          if (!open) {
            setEditingGroupPath('');
            setEditGroupName('');
            setEditGroupParent('');
          }
        }}
        open={editGroupOpen}
        submitLabel="保存"
        title="编辑目录"
        onSubmit={handleEditGroup}
        disabled={updateJob.isPending}
      >
        <div className="grid gap-3">
          <Field
            label="目录名称"
            placeholder="etl"
            value={editGroupName}
            onChange={(event) => setEditGroupName(event.target.value)}
          />
          <SelectField
            label="上级目录"
            value={editGroupParent}
            onValueChange={setEditGroupParent}
            options={[
              { label: '根目录', value: '' },
              ...groupOptions
                .filter((group) => group !== editingGroupPath && !group.startsWith(`${editingGroupPath}/`))
                .map((group) => ({ label: group, value: group })),
            ]}
          />
        </div>
      </Modal>

      <Modal
        onOpenChange={setGroupOpen}
        open={groupOpen}
        submitLabel="创建目录"
        title="新建作业目录"
        onSubmit={handleCreateGroup}
      >
        <div className="grid gap-3">
          <SelectField
            label="父目录"
            value={newGroupParent}
            onValueChange={setNewGroupParent}
            options={[
              { label: '根目录', value: '' },
              ...groupOptions.map((group) => ({ label: group, value: group })),
            ]}
          />
          <Field
            label="目录名称"
            placeholder="ods"
            value={newGroupName}
            onChange={(event) => setNewGroupName(event.target.value)}
          />
        </div>
      </Modal>

      <Modal
        onOpenChange={(open) => {
          if (!open) {
            setSavepointJob(null);
            setBatchSavepointJobs([]);
          }
        }}
        open={Boolean(savepointJob) || batchSavepointJobs.length > 0}
        submitLabel="触发 Savepoint"
        title={batchSavepointJobs.length ? `批量触发 Savepoint · ${batchSavepointJobs.length} 个作业` : `触发 Savepoint · ${savepointJob?.jobName ?? ''}`}
        onSubmit={handleTriggerSavepoint}
        disabled={triggerSavepoint.isPending}
      >
        <div className="space-y-4">
          <Field
            label="Savepoint 保存路径 (目标目录)"
            placeholder="e.g. hdfs:///flink/savepoints/"
            value={savepointTarget}
            onChange={(event) => setSavepointTarget(event.target.value)}
          />
          <label className="mt-2 flex cursor-pointer select-none items-center gap-2">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-zinc-300 text-primary focus:ring-primary/20"
              checked={savepointCancel}
              onChange={(event) => setSavepointCancel(event.target.checked)}
            />
            <span className="text-xs font-semibold text-muted-foreground">同时停止作业 (Cancel Job)</span>
          </label>
        </div>
      </Modal>

      <Modal
        onOpenChange={(open) => !open && setConfirmDialog(null)}
        open={Boolean(confirmDialog)}
        submitLabel={confirmDialog?.submitLabel ?? '确认'}
        title={confirmDialog?.title ?? '确认操作'}
        onSubmit={handleConfirmSubmit}
        disabled={cancelJob.isPending || deleteJob.isPending}
        className="max-w-md"
      >
        <p className="text-sm font-medium leading-6 text-muted-foreground">{confirmDialog?.description}</p>
      </Modal>
    </>
  );
}

function JobOpsView({
  clusterNameById,
  clusterAddressById,
  jobs,
  keyword,
  loading,
  operatingJobIds,
  onBatchCancel,
  onBatchRun,
  onBatchSavepoint,
  onCancel,
  onDelete,
  onEdit,
  onKeywordChange,
  onPageChange,
  onPageSizeChange,
  onRun,
  onSavepoint,
  page,
  pageCount,
  pageSize,
  selectionMode,
  selectedJobIds,
  selectedJobId,
  selectedJobs,
  onSelectedJobIdsChange,
  onSelectionModeChange,
  totalJobs,
}: {
  clusterNameById: Map<number | undefined, string | undefined>;
  clusterAddressById: Map<number | undefined, string | undefined>;
  jobs: ExtendedFlinkJob[];
  keyword: string;
  loading: boolean;
  operatingJobIds: Record<number, 'run' | 'cancel' | 'savepoint' | 'delete' | boolean>;
  onBatchCancel: (jobs: ExtendedFlinkJob[]) => void;
  onBatchRun: (jobs: ExtendedFlinkJob[]) => void;
  onBatchSavepoint: (jobs: ExtendedFlinkJob[]) => void;
  onCancel: (job: FlinkJob) => void;
  onDelete: (job: FlinkJob) => void;
  onEdit: (job: FlinkJob) => void;
  onKeywordChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onRun: (job: FlinkJob) => void;
  onSavepoint: (job: FlinkJob) => void;
  page: number;
  pageCount: number;
  pageSize: number;
  selectionMode: boolean;
  selectedJobIds: number[];
  selectedJobId?: number;
  selectedJobs: ExtendedFlinkJob[];
  onSelectedJobIdsChange: (ids: number[]) => void;
  onSelectionModeChange: (enabled: boolean) => void;
  totalJobs: number;
}) {
  const selectableIds = jobs.map((job) => job.id).filter((id): id is number => Boolean(id));
  const allCurrentPageSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedJobIds.includes(id));
  const selectedRunningJobs = selectedJobs.filter((job) => job.status === 'RUNNING');
  const selectedRunnableJobs = selectedJobs.filter((job) => job.status !== 'RUNNING');

  function toggleAllCurrentPage(checked: boolean) {
    if (checked) {
      onSelectedJobIdsChange(Array.from(new Set([...selectedJobIds, ...selectableIds])));
      return;
    }
    onSelectedJobIdsChange(selectedJobIds.filter((id) => !selectableIds.includes(id)));
  }

  function toggleJob(id: number, checked: boolean) {
    if (checked) {
      onSelectedJobIdsChange(Array.from(new Set([...selectedJobIds, id])));
      return;
    }
    onSelectedJobIdsChange(selectedJobIds.filter((selectedId) => selectedId !== id));
  }

  return (
    <section className="relative flex min-h-0 flex-1 flex-col bg-zinc-50/60">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
        <div>
          <div className="text-sm font-bold text-slate-900">作业运维列表</div>
          <div className="text-xs font-medium text-slate-400">面向巡检、启动停止、保存点和快速编辑</div>
        </div>
      </div>
      <div className={`min-h-0 flex-1 overflow-auto p-4 ${selectionMode ? 'pb-24' : ''}`}>
        <div className="mb-4">
          <TableToolbar
            count={totalJobs}
            onSearchChange={onKeywordChange}
            searchPlaceholder="搜索作业名称、目录、状态或类型"
            searchValue={keyword}
          />
        </div>
        <TableShell>
          <table className="w-full min-w-[940px] border-collapse text-left text-sm">
            <thead className="border-b border-border-subtle bg-slate-50/70 text-xs font-semibold text-slate-500">
              <tr>
                {selectionMode ? (
                  <th className="w-10 px-5 py-3">
                    <input
                      aria-label="选择当前页作业"
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/20"
                      checked={allCurrentPageSelected}
                      disabled={!selectableIds.length}
                      onChange={(event) => toggleAllCurrentPage(event.target.checked)}
                    />
                  </th>
                ) : null}
                <th className="px-5 py-3 font-semibold">作业名称</th>
                <th className="px-5 py-3 font-semibold">目录</th>
                <th className="px-5 py-3 font-semibold">类型</th>
                <th className="px-5 py-3 font-semibold">状态</th>
                <th className="px-5 py-3 font-semibold">集群</th>
                <th className="px-5 py-3 font-semibold">并行度</th>
                <th className="px-5 py-3 font-semibold">提交方式</th>
                <th className="px-5 py-3 font-semibold">Flink Job ID</th>
                <th className="px-5 py-3 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle bg-white">
              {jobs.map((job) => {
                const isRunningJob = job.status === 'RUNNING';
                const isSelected = job.id === selectedJobId;
                const isOperating = job.id ? Boolean(operatingJobIds[job.id]) : false;
                const currentOperation = job.id ? operatingJobIds[job.id] : undefined;
                return (
                  <tr key={job.id ?? job.jobName} className={isSelected ? 'bg-primary/5' : 'transition-colors hover:bg-slate-50/50'}>
                    {selectionMode ? (
                      <td className="px-5 py-3">
                        {job.id ? (
                          <input
                            aria-label={`选择作业 ${job.jobName ?? job.id}`}
                            type="checkbox"
                            className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/20"
                            checked={selectedJobIds.includes(job.id)}
                            onChange={(event) => toggleJob(job.id!, event.target.checked)}
                          />
                        ) : null}
                      </td>
                    ) : null}
                    <td className="max-w-[260px] px-5 py-3">
                      <button
                        type="button"
                        onClick={() => onEdit(job)}
                        className="block max-w-full truncate text-left text-sm font-bold text-slate-900 hover:text-primary"
                        title={job.jobName}
                      >
                        {job.jobName || '未命名作业'}
                      </button>
                      {job.description ? (
                        <div className="mt-0.5 truncate text-xs font-medium text-slate-400" title={job.description}>{job.description}</div>
                      ) : null}
                    </td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-500">{normalizeGroupPath(job.jobGroup) || '未分组'}</td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-600">{jobTypeLabel(job.jobType)}</td>
                    <td className="px-5 py-3">
                      <Badge tone={jobStatusTone(job.status)}>{jobStatusLabel(job.status)}</Badge>
                    </td>
                    <td className="max-w-[180px] truncate px-5 py-3 text-xs font-semibold text-slate-500" title={job.clusterId ? clusterNameById.get(job.clusterId) : undefined}>
                      {job.clusterId ? clusterNameById.get(job.clusterId) || `集群 ${job.clusterId}` : '未绑定'}
                    </td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-500">{job.parallelism ?? 1}</td>
                    <td className="px-5 py-3 text-xs font-semibold text-slate-500">{submitTypeLabel(job.submitType)}</td>
                    {(() => {
                      const address = job.clusterId ? clusterAddressById.get(job.clusterId) : undefined;
                      if (job.flinkJobId && address) {
                        return (
                          <td className="max-w-[190px] truncate px-5 py-3 font-mono text-xs" title={job.flinkJobId}>
                            <a
                              href={getFlinkUiUrl(address, job)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-primary hover:underline font-semibold"
                            >
                              {job.flinkJobId}
                            </a>
                          </td>
                        );
                      }
                      return (
                        <td className="max-w-[190px] truncate px-5 py-3 font-mono text-xs text-slate-500" title={job.flinkJobId}>
                          {job.flinkJobId || '-'}
                        </td>
                      );
                    })()}
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          disabled={loading || isRunningJob || isOperating}
                          aria-label="启动"
                          title="启动"
                          onClick={() => onRun(job)}
                        >
                          {currentOperation === 'run' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          disabled={loading || !isRunningJob || isOperating}
                          aria-label="停止"
                          title="停止"
                          onClick={() => onCancel(job)}
                        >
                          {currentOperation === 'cancel' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Square className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          disabled={loading || !isRunningJob || isOperating}
                          aria-label="保存点"
                          title="保存点"
                          onClick={() => onSavepoint(job)}
                        >
                          {currentOperation === 'savepoint' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Camera className="h-3.5 w-3.5" />
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          disabled={isOperating}
                          aria-label="编辑"
                          title="编辑"
                          onClick={() => onEdit(job)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 text-rose-600 hover:text-rose-700"
                          disabled={loading || isRunningJob || isOperating}
                          aria-label="删除"
                          title="删除"
                          onClick={() => onDelete(job)}
                        >
                          {currentOperation === 'delete' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!jobs.length ? (
                <TableEmpty colSpan={selectionMode ? 10 : 9} message="当前筛选暂无作业，可在左侧筛选中切回「全部」" />
              ) : null}
            </tbody>
          </table>
          <TablePagination
            disabled={loading}
            end={Math.min(page * pageSize, totalJobs)}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
            page={page}
            pageCount={pageCount}
            pageSize={pageSize}
            start={(page - 1) * pageSize + 1}
            total={totalJobs}
          />
        </TableShell>
      </div>
      {selectionMode ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-4">
          <div className="pointer-events-auto flex h-12 max-w-full items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 shadow-md">
            <div className="mr-1 flex h-8 items-center px-2 text-xs font-semibold text-slate-600">
              已选 <span className="mx-1 text-sm font-bold text-slate-900">{selectedJobs.length}</span> 项
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-slate-500"
              disabled={!selectedJobs.length}
              onClick={() => onSelectedJobIdsChange([])}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              清空
            </Button>
            <div className="mx-1 h-5 w-px bg-slate-200" />
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-slate-600"
              disabled={loading || !selectedRunnableJobs.length}
              onClick={() => onBatchRun(selectedJobs)}
            >
              <Play className="h-3.5 w-3.5" />
              启动
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-slate-600"
              disabled={loading || !selectedRunningJobs.length}
              onClick={() => onBatchCancel(selectedJobs)}
            >
              <Square className="h-3.5 w-3.5" />
              取消
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2.5 text-slate-600"
              disabled={loading || !selectedRunningJobs.length}
              onClick={() => onBatchSavepoint(selectedJobs)}
            >
              <Camera className="h-3.5 w-3.5" />
              Savepoint
            </Button>
            <div className="mx-1 h-5 w-px bg-slate-200" />
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-slate-500"
              onClick={() => onSelectionModeChange(false)}
            >
              <X className="h-3.5 w-3.5" />
              退出选择
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

interface FlinkJobLinkInfo {
  flinkJobId?: string;
  status?: string;
  executionMode?: string;
}

function getFlinkUiUrl(address: string, job: FlinkJobLinkInfo): string {
  const flinkJobId = job.flinkJobId || '';
  const rawAddress = address.replace(/^https?:\/\//, '');
  const [host, portPart] = rawAddress.split(':');
  const port = portPart ? portPart.split('/')[0] : '80';

  const isRunning = job.status === 'RUNNING';
  const subPath = isRunning ? 'running' : 'completed';
  const mode = (job.executionMode || '').toLowerCase();

  // 兼容 Application 或者是 Yarn-Application 模式的 Flink UI 路由
  if (mode.includes('application') || mode.includes('app')) {
    return `/flink-ui/${host}/${port}/#/application/${subPath}/${flinkJobId}/overview`;
  }

  // 兼容 Flink 2.x 的作业详情路由规范
  return `/flink-ui/${host}/${port}/#/job/${subPath}/${flinkJobId}/overview`;
}
