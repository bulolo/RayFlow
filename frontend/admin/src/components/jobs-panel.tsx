'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderPlus,
  Play,
  Plus,
  Save,
  Search,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  type FlinkJob,
  type FlinkJobRequest,
  useCancelFlinkJob,
  useDeleteFlinkJob,
  useExecuteFlinkSqlPreview,
  useListFlinkClusters,
  useListFlinkJobs,
  useSubmitFlinkJob,
  useTriggerFlinkSavepoint,
  useUpdateFlinkJob,
} from '@/lib/sdk';
import { getToken } from '@/lib/auth';
import customFetch from '@/lib/custom-fetch';
import { Badge, Button, Field, Modal } from '@/components/ui';
import { fallbackJobs, statusTone } from '@/lib/mock';
import type { ExtendedFlinkJob } from '@/types/extended';
import { toast } from 'sonner';

function normalizeJobs(data: { records?: ExtendedFlinkJob[] } | ExtendedFlinkJob[] | undefined) {
  if (Array.isArray(data)) return data;
  return (data?.records ?? []) as ExtendedFlinkJob[];
}

const SQL_PREVIEW_LIMIT = 50;
type RightPanelTab = 'config' | 'versions' | 'savepoints' | 'info';
const DEFAULT_JOB_GROUP = '未分组';
const CUSTOM_GROUPS_KEY = 'rayflow_flink_job_groups';

type GroupTreeNode = {
  children: GroupTreeNode[];
  key: string;
  label: string;
  rows: ExtendedFlinkJob[];
  total: number;
};

const emptyForm = (firstClusterId?: number): FlinkJobRequest => ({
  jobName: '',
  jobGroup: '',
  jobType: 'SQL',
  submitType: 'REST',
  executionMode: 'standalone',
  clusterId: firstClusterId,
  content: '',
  mainClass: '',
  args: '',
  flinkConfig: '{}',
  parallelism: 1,
  description: '',
  savepointPath: '',
});

const defaultSql = `CREATE TEMPORARY TABLE demo_source (
  id BIGINT,
  name STRING
) WITH (
  'connector' = 'datagen',
  'rows-per-second' = '1',
  'fields.id.kind' = 'sequence',
  'fields.id.start' = '1',
  'fields.id.end' = '1000000',
  'fields.name.length' = '8'
);

SELECT id, name
FROM demo_source;`;

function formatSql(sql: string): string {
  const keywords = [
    'CREATE TEMPORARY TABLE',
    'CREATE TABLE',
    'INSERT INTO',
    'SELECT',
    'FROM',
    'WHERE',
    'GROUP BY',
    'ORDER BY',
    'HAVING',
    'WITH',
    'VALUES',
    'UNION ALL',
    'UNION',
  ];
  let formatted = sql
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*,\s*/g, ',\n  ')
    .replace(/\s*;\s*/g, ';\n\n')
    .trim();

  for (const keyword of keywords) {
    const pattern = new RegExp(`\\s+(${keyword.replace(/\s+/g, '\\s+')})\\b`, 'gi');
    formatted = formatted.replace(pattern, (_, value: string) => `\n${value.toUpperCase()}`);
  }

  formatted = formatted
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');

  return formatted.endsWith(';') ? formatted : `${formatted};`;
}

function formFromJob(job: FlinkJob | null, firstClusterId?: number): FlinkJobRequest {
  if (!job) return emptyForm(firstClusterId);
  return {
    jobName: job.jobName ?? '',
    jobGroup: (job as FlinkJob & { jobGroup?: string }).jobGroup ?? '',
    jobType: job.jobType ?? 'SQL',
    submitType: job.submitType ?? 'REST',
    executionMode: job.executionMode ?? 'standalone',
    clusterId: job.clusterId ?? firstClusterId,
    content: job.content ?? '',
    mainClass: job.mainClass ?? '',
    args: job.args ?? '',
    flinkConfig: job.flinkConfig ?? '{}',
    parallelism: job.parallelism ?? 1,
    description: job.description ?? '',
    savepointPath: job.savepointPath ?? '',
  };
}

function normalizeGroupPath(value?: string): string {
  return (value ?? '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean)
    .join('/');
}

function buildGroupTree(groups: Array<{ key: string; rows: ExtendedFlinkJob[] }>): GroupTreeNode[] {
  const nodeByPath = new Map<string, GroupTreeNode>();

  function ensureNode(path: string): GroupTreeNode {
    const normalizedPath = normalizeGroupPath(path);
    const existing = nodeByPath.get(normalizedPath);
    if (existing) return existing;

    const parts = normalizedPath.split('/');
    let currentPath = '';
    let parent: GroupTreeNode | null = null;
    let current: GroupTreeNode | null = null;

    for (const part of parts) {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      current = nodeByPath.get(currentPath) ?? null;
      if (!current) {
        current = {
          children: [],
          key: currentPath,
          label: part,
          rows: [],
          total: 0,
        };
        nodeByPath.set(currentPath, current);
        parent?.children.push(current);
      }
      parent = current;
    }

    return current!;
  }

  for (const group of groups) {
    if (group.key === DEFAULT_JOB_GROUP) continue;
    const node = ensureNode(group.key);
    node.rows = group.rows;
  }

  function sortAndCount(nodes: GroupTreeNode[]): GroupTreeNode[] {
    return nodes
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((node) => {
        node.children = sortAndCount(node.children);
        node.total = node.rows.length + node.children.reduce((sum, child) => sum + child.total, 0);
        return node;
      });
  }

  const defaultGroup = groups.find((group) => group.key === DEFAULT_JOB_GROUP);
  const tree = sortAndCount(Array.from(nodeByPath.values()).filter((node) => !node.key.includes('/')));
  tree.push({
    children: [],
    key: DEFAULT_JOB_GROUP,
    label: DEFAULT_JOB_GROUP,
    rows: defaultGroup?.rows ?? [],
    total: defaultGroup?.rows.length ?? 0,
  });
  return tree;
}

function collectGroupRows(node: GroupTreeNode): ExtendedFlinkJob[] {
  return [...node.rows, ...node.children.flatMap((child) => collectGroupRows(child))];
}

function groupPathChain(path: string): string[] {
  const parts = normalizeGroupPath(path).split('/').filter(Boolean);
  return parts.map((_, index) => parts.slice(0, index + 1).join('/'));
}

export function JobsPanel() {
  const [hasToken, setHasToken] = useState(() => Boolean(getToken()));
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [draft, setDraft] = useState<FlinkJobRequest>(emptyForm());
  const [jobSearch, setJobSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupParent, setNewGroupParent] = useState('');
  const [customGroups, setCustomGroups] = useState<string[]>([]);
  const [newJob, setNewJob] = useState<FlinkJobRequest>(emptyForm());
  const [savepointJob, setSavepointJob] = useState<FlinkJob | null>(null);
  const [savepointTarget, setSavepointTarget] = useState('');
  const [savepointCancel, setSavepointCancel] = useState(false);
  const [previewData, setPreviewData] = useState<{ columns: any[]; data: any[] } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(300);
  const [settingsWidth, setSettingsWidth] = useState(320);
  const [previewHeight, setPreviewHeight] = useState(224);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('config');
  const [draggingJobId, setDraggingJobId] = useState<number | null>(null);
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

  const lineNumbersRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const syncToken = () => setHasToken(Boolean(getToken()));
    window.addEventListener('storage', syncToken);
    window.addEventListener('rayflow-auth-change', syncToken);
    return () => {
      window.removeEventListener('storage', syncToken);
      window.removeEventListener('rayflow-auth-change', syncToken);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const stored = JSON.parse(window.localStorage.getItem(CUSTOM_GROUPS_KEY) || '[]');
      if (Array.isArray(stored)) setCustomGroups(stored.filter((item) => typeof item === 'string').map(normalizeGroupPath).filter(Boolean));
    } catch {
      setCustomGroups([]);
    }
  }, []);

  const clusters = useListFlinkClusters({ query: { enabled: hasToken } });
  const jobs = useListFlinkJobs({ current: 1, size: 100 }, { query: { enabled: hasToken } });
  const submitJob = useSubmitFlinkJob();
  const updateJob = useUpdateFlinkJob();
  const deleteJob = useDeleteFlinkJob();
  const cancelJob = useCancelFlinkJob();
  const triggerSavepoint = useTriggerFlinkSavepoint();
  const previewSql = useExecuteFlinkSqlPreview();

  const clusterList = clusters.data ?? [];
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
  const jobGroups = useMemo(() => {
    const groupNames = new Set<string>(customGroups);
    const groups = new Map<string, ExtendedFlinkJob[]>();
    for (const job of filteredJobs) {
      const key = normalizeGroupPath(job.jobGroup) || DEFAULT_JOB_GROUP;
      groupNames.add(key);
      groups.set(key, [...(groups.get(key) ?? []), job]);
    }
    groupNames.add(DEFAULT_JOB_GROUP);
    return Array.from(groupNames)
      .sort((a, b) => {
        if (a === DEFAULT_JOB_GROUP) return 1;
        if (b === DEFAULT_JOB_GROUP) return -1;
        return a.localeCompare(b);
      })
      .map((key) => ({ key, label: key, rows: groups.get(key) ?? [] }));
  }, [customGroups, filteredJobs]);
  const groupOptions = useMemo(() => jobGroups.map((group) => group.key).filter((key) => key !== DEFAULT_JOB_GROUP), [jobGroups]);
  const groupTree = useMemo(() => buildGroupTree(jobGroups), [jobGroups]);
  const clusterNameById = useMemo(() => new Map(clusterList.map((cluster) => [cluster.id, cluster.clusterName])), [clusterList]);
  const runningCount = currentJobs.filter((job) => job.status === 'RUNNING').length;
  const failedCount = currentJobs.filter((job) => job.status === 'FAILED').length;
  const saving = submitJob.isPending || updateJob.isPending;
  const isRunning = selectedJob?.status === 'RUNNING';
  const isSql = draft.jobType === 'SQL';

  // 状态驱动的智能动态轮询：仅在当前有作业处于 RUNNING 状态时，每 3 秒自动拉取一次最新状态，任务结束即停止，避免接口过度承压
  useEffect(() => {
    const hasRunningJob = baseJobs.some((job) => job.status === 'RUNNING');
    if (!hasRunningJob) return;

    const timer = setInterval(() => {
      jobs.refetch();
    }, 3000);

    return () => clearInterval(timer);
  }, [baseJobs, jobs]);

  useEffect(() => {
    if (!selectedJobId && currentJobs[0]?.id) {
      setSelectedJobId(currentJobs[0].id);
    }
  }, [currentJobs, selectedJobId]);

  useEffect(() => {
    setDraft(formFromJob(selectedJob, firstClusterId));
    setPreviewData(null);
  }, [selectedJob, firstClusterId]);

  useEffect(() => {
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
    if (createOpen) {
      setNewJob({
        ...emptyForm(firstClusterId ? Number(firstClusterId) : undefined),
        content: defaultSql,
      });
    }
  }, [createOpen, firstClusterId]);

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

  const lineNumbers = useMemo(() => {
    const lines = (draft.content ?? '').split('\n');
    return Array.from({ length: Math.max(lines.length, 1) }, (_, i) => i + 1);
  }, [draft.content]);

  function handleEditorScroll() {
    if (textareaRef.current && lineNumbersRef.current) {
      lineNumbersRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  }

  async function startFlinkJob(id: number) {
    return customFetch<FlinkJob>(`/api/flink/jobs/${id}/start`, { method: 'POST' });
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
      setPreviewHeight(Math.min(420, Math.max(140, startHeight + startY - moveEvent.clientY)));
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
      await jobs.refetch();
      if (created.id) setSelectedJobId(created.id);
      setCreateOpen(false);
      toast.success(`作业「${newJob.jobName}」已创建`);
    } catch (err: any) {
      toast.error(err.message || err.response?.data?.message || '创建作业失败');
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
      await jobs.refetch();
      toast.success(`作业「${draft.jobName}」已保存`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || err.message || '保存作业失败');
    }
  }

  async function handleRun() {
    if (!selectedJob?.id) return;
    try {
      await handleSave();
      await startFlinkJob(selectedJob.id);
      await jobs.refetch();
      toast.success(`作业「${draft.jobName}」已提交到 Flink`);
    } catch (err: any) {
      await jobs.refetch();
      toast.error(err.response?.data?.message || err.message || '启动作业失败');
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
          await jobs.refetch();
          toast.success(`作业「${selectedJob.jobName}」已停止`);
          setConfirmDialog(null);
        } catch (err: any) {
          toast.error(err.response?.data?.message || '停止作业失败，请确认 Flink Job ID 已配置且集群在线');
        }
      },
    });
  }

  async function handleDelete(job: FlinkJob) {
    if (!job.id) return;
    setConfirmDialog({
      title: '删除 Flink 作业',
      description: `确认删除 Flink 作业「${job.jobName ?? job.id}」？此操作只删除 RayFlow 内的作业配置。`,
      submitLabel: '删除作业',
      onConfirm: async () => {
        try {
          await deleteJob.mutateAsync({ id: job.id! });
          await jobs.refetch();
          if (selectedJobId === job.id) setSelectedJobId(null);
          toast.success(`作业「${job.jobName}」已删除`);
          setConfirmDialog(null);
        } catch (err: any) {
          toast.error(err.response?.data?.message || '删除作业失败');
        }
      },
    });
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
    setDraft({ ...draft, content: formatSql(content) });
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
      await jobs.refetch();
      toast.success(`作业「${job.jobName}」已移动到「${group}」`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || err.message || '移动作业失败');
    } finally {
      setDraggingJobId(null);
    }
  }

  function handleGroupDrop(event: React.DragEvent, group: string) {
    event.preventDefault();
    const jobId = Number(event.dataTransfer.getData('text/plain') || draggingJobId);
    const job = currentJobs.find((item) => item.id === jobId);
    if (!job) {
      setDraggingJobId(null);
      return;
    }
    void moveJobToGroup(job, group);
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
          await jobs.refetch();
          toast.success(rows.length ? `目录「${group}」及 ${rows.length} 个作业已删除` : `目录「${group}」已删除`);
          setConfirmDialog(null);
        } catch (err: any) {
          toast.error(err.response?.data?.message || err.message || '删除目录失败');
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
    setPreviewLoading(true);
    setPreviewData(null);
    try {
      const res = await previewSql.mutateAsync({
        data: {
          clusterId: draft.clusterId,
          sql: draft.content,
          jobName: draft.jobName,
          limit: SQL_PREVIEW_LIMIT,
        } as any,
      });
      setPreviewData({
        columns: res?.columns ?? [],
        data: res?.data ?? [],
      });
    } catch (err: any) {
      toast.error(err.response?.data?.message || err.message || 'SQL 查询执行失败');
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleTriggerSavepoint() {
    if (!savepointJob?.id) return;
    try {
      await triggerSavepoint.mutateAsync({
        id: savepointJob.id,
        data: {
          targetDirectory: savepointTarget.trim() || undefined,
          cancelJob: savepointCancel,
        },
      });
      setSavepointJob(null);
      setSavepointTarget('');
      setSavepointCancel(false);
      await jobs.refetch();
      toast.success('Savepoint 触发成功');
    } catch (err: any) {
      toast.error(err.response?.data?.message || '触发 Savepoint 失败');
    }
  }

  return (
    <>
      <div className="flex h-[calc(100vh-112px)] min-h-[720px] overflow-hidden rounded-lg border border-border-subtle bg-white shadow-card max-lg:h-[760px]">
        <aside
          className="flex shrink-0 flex-col border-r border-slate-200 bg-zinc-50/60"
          style={{ width: sidebarWidth }}
        >
          <div className="flex h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 shrink-0">
            <div className="flex h-9 flex-1 items-center gap-1.5 rounded-lg border border-slate-200 bg-zinc-50/80 px-2.5">
              <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <input
                value={jobSearch}
                onChange={(event) => setJobSearch(event.target.value)}
                placeholder="搜索作业..."
                className="min-w-0 flex-1 bg-transparent text-xs outline-none"
              />
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <Button 
                onClick={() => setGroupOpen(true)} 
                className="h-8 rounded-lg px-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-650 active:scale-95 transition-all shadow-sm" 
                title="新建目录"
              >
                <FolderPlus className="h-4 w-4" />
              </Button>
              <Button 
                onClick={() => setCreateOpen(true)} 
                className="h-8 rounded-lg px-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-650 active:scale-95 transition-all shadow-sm" 
                title="新建作业"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {groupTree.length === 0 || (groupTree.length === 1 && groupTree[0].key === DEFAULT_JOB_GROUP && groupTree[0].total === 0) ? (
              <div className="flex h-48 flex-col items-center justify-center text-center text-slate-400 p-4 select-none animate-in fade-in-50 duration-200">
                <Search className="h-6 w-6 text-slate-300 mb-2 stroke-[1.5]" />
                <span className="text-xs font-semibold">未找到匹配作业</span>
                <span className="text-[10px] text-slate-400 mt-1">请尝试更换搜索词，或新建作业</span>
              </div>
            ) : (
              groupTree.map((group) => (
                <JobGroupNode
                  key={group.key}
                  collapsedGroups={collapsedGroups}
                  draggingJobId={draggingJobId}
                  node={group}
                  selectedJobId={selectedJob?.id}
                  onDrop={handleGroupDrop}
                  onJobContextMenu={openJobContextMenu}
                  onJobSelect={(job) => job.id && setSelectedJobId(job.id)}
                  onGroupContextMenu={openGroupContextMenu}
                  onToggle={toggleGroup}
                  onDragEnd={() => setDraggingJobId(null)}
                  onDragStart={(event, job) => {
                    if (!job.id) return;
                    setDraggingJobId(job.id);
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', String(job.id));
                  }}
                />
              ))
            )}
          </div>
        </aside>
        <div
          role="separator"
          aria-orientation="vertical"
          title="拖动调整作业导航宽度"
          onMouseDown={(event) => startHorizontalResize(event, sidebarWidth, setSidebarWidth, { min: 240, max: 460 })}
          className="group relative z-10 w-1 shrink-0 cursor-col-resize bg-slate-100 transition hover:bg-primary/20"
        >
          <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-slate-300 group-hover:bg-primary" />
        </div>

          <main className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div
              className="grid min-h-0 flex-1 bg-zinc-50/60"
              style={{ gridTemplateColumns: `minmax(0, 1fr) 5px ${settingsWidth}px` }}
            >
              <section
                className="grid min-h-0 min-w-0 bg-white"
                style={{ gridTemplateRows: isSql ? `minmax(0, 1fr) ${previewHeight}px` : 'minmax(0, 1fr)' }}
              >
                <div className="min-h-0 min-w-0">
                  {isSql ? (
                    <SqlEditor
                      content={draft.content ?? ''}
                      lineNumbers={lineNumbers}
                      lineNumbersRef={lineNumbersRef}
                      textareaRef={textareaRef}
                      onScroll={handleEditorScroll}
                      onChange={(content) => setDraft({ ...draft, content })}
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
                      clusterName={draft.clusterId ? clusterNameById.get(draft.clusterId) : undefined}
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
                {isSql && (
                  <PreviewPanel
                    data={previewData}
                    loading={previewLoading}
                    onClear={() => setPreviewData(null)}
                    onResizeStart={startVerticalResize}
                  />
                )}
              </section>

              <div
                role="separator"
                aria-orientation="vertical"
                title="拖动调整配置面板宽度"
                onMouseDown={(event) => startHorizontalResize(event, settingsWidth, setSettingsWidth, { direction: 'left', min: 260, max: 520 })}
                className="group relative cursor-col-resize bg-slate-100 transition hover:bg-primary/20"
              >
                <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-slate-300 group-hover:bg-primary" />
              </div>

              <aside className="flex min-h-0 flex-col border-l border-slate-200 bg-zinc-50/50">
                <div className="flex h-12 shrink-0 items-center justify-center border-b border-slate-200 bg-slate-50/50 backdrop-blur-sm px-3">
                  <RightPanelTabs activeTab={rightPanelTab} onChange={setRightPanelTab} />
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
                    />
                  )}
                  {rightPanelTab === 'info' && (
                    <JobInfoPanel
                      job={selectedJob}
                    />
                  )}
                </div>
              </aside>
            </div>
          </main>
      </div>

      {jobContextMenu && (
        <div
          className="fixed z-[60] w-44 overflow-hidden rounded-lg border border-border-subtle bg-white p-1.5 shadow-[var(--shadow-card-hover)]"
          style={{ left: jobContextMenu.x, top: jobContextMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="truncate border-b border-border-subtle px-2.5 py-2 text-xs font-bold text-slate-500">
            {jobContextMenu.job.jobName || '-'}
          </div>
          <button
            type="button"
            onClick={handleContextDelete}
            disabled={jobContextMenu.job.status === 'RUNNING'}
            className="mt-1 flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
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
          <div className="truncate border-b border-border-subtle px-2.5 py-2 text-xs font-bold text-slate-500">
            {groupContextMenu.group}
          </div>
          <button
            type="button"
            onClick={handleDeleteGroup}
            disabled={groupContextMenu.group === DEFAULT_JOB_GROUP}
            className="mt-1 flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-transparent"
          >
            <Trash2 className="h-3.5 w-3.5" />
            删除目录
          </button>
          {groupContextMenu.rows.length > 0 && groupContextMenu.group !== DEFAULT_JOB_GROUP && (
            <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400">目录内作业会一起删除</div>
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
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">所属目录</span>
            <select
              value={newJob.jobGroup || ''}
              onChange={(event) => setNewJob({ ...newJob, jobGroup: event.target.value })}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
            >
              <option value="">未分组</option>
              {groupOptions.map((group) => (
                <option key={group} value={group}>{group}</option>
              ))}
            </select>
          </label>
          <Field
            label="描述"
            placeholder="说明这个 Flink 作业的用途"
            value={newJob.description ?? ''}
            onChange={(event) => setNewJob({ ...newJob, description: event.target.value })}
          />
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">作业类型</span>
            <select
              value={newJob.jobType}
              onChange={(event) => setNewJob({ ...newJob, jobType: event.target.value as any })}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
            >
              <option value="SQL">SQL</option>
              <option value="JAR">JAR</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">运行集群</span>
            <select
              value={String(newJob.clusterId ?? '')}
              onChange={(event) => setNewJob({ ...newJob, clusterId: Number(event.target.value) || undefined })}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
            >
              <option value="">选择运行集群</option>
              {clusterList.map((cluster) => (
                <option key={cluster.id} value={cluster.id}>{cluster.clusterName}</option>
              ))}
            </select>
          </label>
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
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">父目录</span>
            <select
              value={newGroupParent}
              onChange={(event) => setNewGroupParent(event.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
            >
              <option value="">根目录</option>
              {groupOptions.map((group) => (
                <option key={group} value={group}>{group}</option>
              ))}
            </select>
          </label>
          <Field
            label="目录名称"
            placeholder="ods"
            value={newGroupName}
            onChange={(event) => setNewGroupName(event.target.value)}
          />
        </div>
      </Modal>

      <Modal
        onOpenChange={(open) => !open && setSavepointJob(null)}
        open={Boolean(savepointJob)}
        submitLabel="触发 Savepoint"
        title={`触发 Savepoint · ${savepointJob?.jobName ?? ''}`}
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
              className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/20"
              checked={savepointCancel}
              onChange={(event) => setSavepointCancel(event.target.checked)}
            />
            <span className="text-xs font-semibold text-slate-600">同时停止作业 (Cancel Job)</span>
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
        <p className="text-sm font-medium leading-6 text-slate-600">{confirmDialog?.description}</p>
      </Modal>
    </>
  );
}

function SqlEditor({
  content,
  lineNumbers,
  lineNumbersRef,
  textareaRef,
  onScroll,
  onChange,
  onFormat,
  onQuery,
  onRun,
  onSave,
  onCancel,
  queryDisabled,
  runDisabled,
  saveDisabled,
  cancelDisabled,
  jobName,
  clusterName,
  status,
}: {
  content: string;
  lineNumbers: number[];
  lineNumbersRef: React.RefObject<HTMLDivElement | null>;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onScroll: () => void;
  onChange: (content: string) => void;
  onFormat: () => void;
  onQuery: () => void;
  onRun: () => void;
  onSave: () => void;
  onCancel: () => void;
  queryDisabled: boolean;
  runDisabled: boolean;
  saveDisabled: boolean;
  cancelDisabled: boolean;
  jobName: string;
  clusterName?: string;
  status?: string;
}) {
  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    // 拦截 Tab 键做 2 空格缩进，而不是转移焦点
    if (event.key === 'Tab') {
      event.preventDefault();
      const textarea = event.currentTarget;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const value = textarea.value;
      const newValue = value.substring(0, start) + '  ' + value.substring(end);
      onChange(newValue);
      setTimeout(() => {
        textarea.selectionStart = textarea.selectionEnd = start + 2;
      }, 0);
    }
    
    // Cmd + S 或 Ctrl + S 快捷键保存
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (!saveDisabled) onSave();
    }

    // Cmd + Enter 或 Ctrl + Enter 快捷键一键查询预览
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault();
      if (!queryDisabled) onQuery();
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-white font-mono">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50/50 backdrop-blur-sm px-4">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-6 w-6 items-center justify-center rounded bg-blue-50 border border-blue-100 shrink-0">
            <FileCode2 className="h-3.5 w-3.5 text-primary" />
          </div>
          <span className="shrink-0 rounded-md bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/50 px-2 py-0.5 text-[9px] font-bold text-blue-600 uppercase tracking-wide">
            SQL
          </span>
          <span className="text-xs font-bold text-slate-800 truncate max-w-[150px] tracking-tight" title={jobName}>
            {jobName}
          </span>
          {clusterName && (
            <span className="hidden md:inline-block shrink-0 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[9px] font-bold text-slate-500">
              集群: {clusterName}
            </span>
          )}
          {status && status !== 'CREATED' && (
            <span className="shrink-0 inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200/60 px-2 py-0.5 text-[9px] font-bold text-emerald-700">
              <span className="h-1 w-1 rounded-full bg-emerald-500 animate-pulse" />
              {status}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button 
            onClick={onSave} 
            disabled={saveDisabled} 
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50 hover:text-slate-800 disabled:opacity-50 transition-all duration-150 active:scale-95 shadow-sm"
          >
            <Save className="h-3.5 w-3.5 text-slate-500" />
            保存
          </Button>
          <Button 
            onClick={onFormat} 
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50 hover:text-slate-800 transition-all duration-150 active:scale-95 shadow-sm"
          >
            <Wand2 className="h-3.5 w-3.5 text-primary" />
            格式化
          </Button>
          <Button 
            onClick={onQuery} 
            disabled={queryDisabled} 
            className="h-8 rounded-lg border border-blue-200 bg-blue-50/50 px-3 text-[11px] font-bold text-blue-600 hover:bg-blue-50 hover:text-blue-750 disabled:opacity-50 transition-all duration-150 active:scale-95 shadow-sm"
          >
            查询预览
          </Button>
          {status === 'RUNNING' ? (
            <Button 
              onClick={onCancel} 
              disabled={cancelDisabled} 
              className="h-8 rounded-lg bg-rose-600 border border-rose-700 px-3 text-[11px] font-bold text-white hover:bg-rose-500 hover:shadow-[0_2px_8px_rgba(244,63,94,0.3)] disabled:opacity-50 transition-all duration-150 active:scale-95"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              停止运行
            </Button>
          ) : (
            <Button 
              onClick={onRun} 
              disabled={runDisabled} 
              className="h-8 rounded-lg bg-emerald-600 border border-emerald-700 px-3 text-[11px] font-bold text-white hover:bg-emerald-500 hover:shadow-[0_2px_8px_rgba(16,185,129,0.3)] disabled:opacity-50 transition-all duration-150 active:scale-95"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              运行作业
            </Button>
          )}
          <div className="ml-2 h-4 w-px bg-slate-200" />
          <span className="text-[10px] font-bold text-slate-400 tracking-wider">LINES: {lineNumbers.length}</span>
        </div>
      </div>
      <div className="grid min-h-0 flex-1" style={{ gridTemplateColumns: '3.5rem minmax(0, 1fr)' }}>
        <div
          ref={lineNumbersRef}
          className="select-none overflow-hidden border-r border-slate-100 bg-slate-50/30 py-3 pr-3 text-right text-xs leading-6 text-slate-400 font-medium"
        >
          {lineNumbers.map((n) => (
            <div key={n} className="h-6">{n}</div>
          ))}
        </div>
        <div className="relative flex min-h-0 min-w-0">
          <textarea
            ref={textareaRef}
            value={content}
            onScroll={onScroll}
            onKeyDown={handleKeyDown}
            onChange={(event) => onChange(event.target.value)}
            spellCheck={false}
            className="relative z-10 block h-full min-h-0 w-full flex-1 resize-none overflow-auto bg-white p-3 text-xs leading-6 text-slate-800 outline-none font-mono focus:bg-slate-50/[0.1] transition-colors"
            placeholder="-- 编写 Flink SQL"
            style={{ tabSize: 2 }}
          />
        </div>
      </div>
    </div>
  );
}

function JarConfigPanel({
  draft,
  onChange,
  onSave,
  onRun,
  onCancel,
  saveDisabled,
  runDisabled,
  cancelDisabled,
  clusterName,
  status,
}: {
  draft: FlinkJobRequest;
  onChange: (value: FlinkJobRequest) => void;
  onSave: () => void;
  onRun: () => void;
  onCancel: () => void;
  saveDisabled: boolean;
  runDisabled: boolean;
  cancelDisabled: boolean;
  clusterName?: string;
  status?: string;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50/50 backdrop-blur-sm px-4">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-6 w-6 items-center justify-center rounded bg-blue-50 border border-blue-100 shrink-0">
            <FileCode2 className="h-3.5 w-3.5 text-primary" />
          </div>
          <span className="shrink-0 rounded-md bg-gradient-to-r from-amber-50 to-orange-50 border border-amber-200/50 px-2 py-0.5 text-[9px] font-bold text-amber-600 uppercase tracking-wide">
            JAR
          </span>
          <span className="text-xs font-bold text-slate-850 truncate max-w-[150px] tracking-tight" title={draft.jobName}>
            {draft.jobName || '未命名作业'}
          </span>
          {clusterName && (
            <span className="hidden md:inline-block shrink-0 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[9px] font-bold text-slate-500">
              集群: {clusterName}
            </span>
          )}
          {status && status !== 'CREATED' && (
            <span className="shrink-0 inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200/60 px-2 py-0.5 text-[9px] font-bold text-emerald-700">
              <span className="h-1 w-1 rounded-full bg-emerald-500 animate-pulse" />
              {status}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button 
            onClick={onSave} 
            disabled={saveDisabled} 
            className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-600 hover:bg-slate-50 hover:text-slate-800 disabled:opacity-50 transition-all duration-150 active:scale-95 shadow-sm"
          >
            <Save className="h-3.5 w-3.5 text-slate-500" />
            保存
          </Button>
          {status === 'RUNNING' ? (
            <Button 
              onClick={onCancel} 
              disabled={cancelDisabled} 
              className="h-8 rounded-lg bg-rose-600 border border-rose-700 px-3 text-[11px] font-bold text-white hover:bg-rose-500 hover:shadow-[0_2px_8px_rgba(244,63,94,0.3)] disabled:opacity-50 transition-all duration-150 active:scale-95"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              停止运行
            </Button>
          ) : (
            <Button 
              onClick={onRun} 
              disabled={runDisabled} 
              className="h-8 rounded-lg bg-emerald-600 border border-emerald-700 px-3 text-[11px] font-bold text-white hover:bg-emerald-500 hover:shadow-[0_2px_8px_rgba(16,185,129,0.3)] disabled:opacity-50 transition-all duration-150 active:scale-95"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              运行作业
            </Button>
          )}
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        <Field
          label="JAR 路径 (后端本地文件)"
          placeholder="e.g. /opt/flink/usrlib/my-job.jar"
          value={draft.content ?? ''}
          onChange={(event) => onChange({ ...draft, content: event.target.value })}
        />
        <Field
          label="入口类 (Main Class，可选)"
          placeholder="e.g. com.example.MyFlinkJob"
          value={draft.mainClass ?? ''}
          onChange={(event) => onChange({ ...draft, mainClass: event.target.value })}
        />
      </div>
    </div>
  );
}

function JobGroupNode({
  collapsedGroups,
  draggingJobId,
  level = 0,
  node,
  onDragEnd,
  onDragStart,
  onDrop,
  onGroupContextMenu,
  onJobContextMenu,
  onJobSelect,
  onToggle,
  selectedJobId,
}: {
  collapsedGroups: Record<string, boolean>;
  draggingJobId: number | null;
  level?: number;
  node: GroupTreeNode;
  onDragEnd: () => void;
  onDragStart: (event: React.DragEvent, job: ExtendedFlinkJob) => void;
  onDrop: (event: React.DragEvent, group: string) => void;
  onGroupContextMenu: (event: React.MouseEvent, group: string, rows: ExtendedFlinkJob[]) => void;
  onJobContextMenu: (event: React.MouseEvent, job: ExtendedFlinkJob) => void;
  onJobSelect: (job: ExtendedFlinkJob) => void;
  onToggle: (key: string) => void;
  selectedJobId?: number;
}) {
  const collapsed = collapsedGroups[node.key];
  const canExpand = node.children.length > 0 || node.rows.length > 0;

  return (
    <div className="mb-1">
      <button
        type="button"
        onClick={() => canExpand && onToggle(node.key)}
        onContextMenu={(event) => onGroupContextMenu(event, node.key, collectGroupRows(node))}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => onDrop(event, node.key)}
        className={`mb-1 flex h-8 w-full items-center justify-between rounded-md pr-2 text-left text-xs font-black transition ${
          draggingJobId ? 'bg-white text-primary ring-1 ring-primary/20' : 'text-slate-500 hover:bg-white hover:text-slate-800'
        }`}
        style={{ paddingLeft: `${8 + level * 14}px` }}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {canExpand ? (
            collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <span className="h-3.5 w-3.5" />
          )}
          <Folder className="h-3.5 w-3.5" />
          <span className="truncate">{node.label}</span>
        </span>
        <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] text-slate-500">{node.total}</span>
      </button>
      {!collapsed && (
        <div className="space-y-1">
          {node.children.map((child) => (
            <JobGroupNode
              key={child.key}
              collapsedGroups={collapsedGroups}
              draggingJobId={draggingJobId}
              level={level + 1}
              node={child}
              selectedJobId={selectedJobId}
              onDrop={onDrop}
              onJobContextMenu={onJobContextMenu}
              onJobSelect={onJobSelect}
              onGroupContextMenu={onGroupContextMenu}
              onToggle={onToggle}
              onDragEnd={onDragEnd}
              onDragStart={onDragStart}
            />
          ))}
          {node.rows.map((job) => {
            const active = job.id === selectedJobId;
            return (
              <button
                key={job.id ?? job.jobName}
                type="button"
                draggable={Boolean(job.id)}
                onClick={() => onJobSelect(job)}
                onContextMenu={(event) => onJobContextMenu(event, job)}
                onDragStart={(event) => onDragStart(event, job)}
                onDragEnd={onDragEnd}
                className={`group flex w-full items-start gap-2 rounded-lg border py-2.5 pr-3 text-left transition ${
                  active ? 'border-primary bg-primary text-white shadow-sm' : 'border-border-subtle bg-white hover:border-primary/20 hover:shadow-sm'
                }`}
                style={{ paddingLeft: `${12 + (level + 1) * 14}px` }}
              >
                <FileCode2 className={`mt-0.5 h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-primary'}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-bold">{job.jobName || '-'}</span>
                  <span className={`mt-1 block truncate text-xs font-medium ${active ? 'text-white/75' : 'text-slate-500'}`}>
                    {job.description || '暂无描述'}
                  </span>
                  <span className={`mt-1 block truncate text-[11px] font-semibold ${active ? 'text-white/80' : 'text-slate-500'}`}>
                    {job.jobType} · {job.status || 'UNKNOWN'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function PreviewPanel({
  data,
  loading,
  onClear,
  onResizeStart,
}: {
  data: { columns: any[]; data: any[] } | null;
  loading: boolean;
  onClear: () => void;
  onResizeStart: (event: React.MouseEvent) => void;
}) {
  return (
    <div className="min-h-0 border-t border-border-subtle bg-white font-mono text-xs text-slate-700">
      <div
        role="separator"
        aria-orientation="horizontal"
        title="拖动调整查询结果高度"
        onMouseDown={onResizeStart}
        className="h-1 cursor-row-resize bg-slate-100 transition hover:bg-primary/20"
      />
      <div className="flex h-9 items-center justify-between border-b border-slate-200 bg-slate-50 px-3">
        <span className="font-semibold text-slate-500">查询结果</span>
        <button type="button" onClick={onClear} className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] text-slate-500 hover:text-slate-900">
          清空
        </button>
      </div>
      <div className="h-[calc(100%-2.5rem)] overflow-auto p-2">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-slate-500">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-200 border-t-primary" />
            正在抓取预览结果...
          </div>
        ) : !data ? (
          <div className="flex h-full items-center justify-center text-slate-500">暂无预览数据</div>
        ) : data.data.length === 0 ? (
          <div className="flex h-full items-center justify-center text-slate-500">查询成功，但结果为空</div>
        ) : (
          <table className="w-full border-collapse text-left text-[11px]">
            <thead>
              <tr className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-550">
                {data.columns.map((col: any) => (
                  <th key={col.name} className="px-3 py-2 font-semibold select-none">
                    {col.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.data.map((row: any, idx: number) => (
                <tr key={idx} className="border-b border-slate-100/70 hover:bg-blue-50/30 even:bg-slate-50/20 transition-colors">
                  {data.columns.map((col: any) => (
                    <td key={col.name} className="max-w-xs truncate px-3 py-1.5 transition-colors">
                      {row[col.name] !== null && row[col.name] !== undefined ? (
                        row[col.name] === '' ? (
                          <span className="text-slate-300 italic text-[10px] select-none">empty</span>
                        ) : (
                          String(row[col.name])
                        )
                      ) : (
                        <span className="text-slate-350 italic text-[10px] font-normal select-none">null</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function RightPanelTabs({
  activeTab,
  onChange,
}: {
  activeTab: RightPanelTab;
  onChange: (tab: RightPanelTab) => void;
}) {
  const tabs: Array<{ key: RightPanelTab; label: string }> = [
    { key: 'config', label: '配置' },
    { key: 'versions', label: '版本' },
    { key: 'savepoints', label: '快照' },
    { key: 'info', label: '信息' },
  ];

  return (
    <div className="grid grid-cols-4 rounded-xl border border-slate-200 bg-slate-100/85 p-1 shadow-inner w-full">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          onClick={() => onChange(tab.key)}
          className={`h-8 rounded-lg text-xs font-bold transition-all duration-200 ${
            activeTab === tab.key
              ? 'bg-white text-primary shadow-sm ring-1 ring-black/[0.01] border-slate-200/50'
              : 'text-slate-500 hover:text-slate-850 hover:bg-white/40'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

function VersionsPanel({
  draft,
  job,
}: {
  draft: FlinkJobRequest;
  job: FlinkJob | null;
}) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_8px_rgba(0,0,0,0.015)]">
      <div className="text-xs font-bold text-slate-550 border-b border-slate-100 pb-2">历史版本</div>
      <div className="mt-3 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-[11px] font-semibold leading-relaxed text-slate-400">
        当前后端还没有独立的版本记录表。这里展示当前草稿快照，后续接入后可展示每次发布版本。
      </div>
      <div className="mt-4 space-y-1 text-xs text-slate-600">
        <InfoRow label="当前作业" value={draft.jobName || job?.jobName || '-'} />
        <InfoRow label="作业类型" value={draft.jobType || job?.jobType || '-'} />
        <InfoRow label="更新时间" value={job?.updatedAt || '-'} />
      </div>
    </div>
  );
}

function SavepointsPanel({
  isRunning,
  job,
  onTrigger,
}: {
  isRunning: boolean;
  job: FlinkJob | null;
  onTrigger: () => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_8px_rgba(0,0,0,0.015)]">
      <div className="text-xs font-bold text-slate-550 border-b border-slate-100 pb-2">保存点 (Savepoints)</div>
      <div className="mt-3 space-y-1 text-xs text-slate-600">
        <InfoRow label="Flink Job ID" value={job?.flinkJobId || '-'} />
        <InfoRow label="当前状态" value={job?.status || '-'} />
        <InfoRow label="恢复路径" value={job?.savepointPath || '-'} />
      </div>
      <Button 
        onClick={onTrigger} 
        disabled={!job || !isRunning} 
        className="mt-4 h-8 w-full rounded-lg bg-primary text-white border-transparent hover:bg-primary/95 transition-all shadow-sm active:scale-95 flex items-center justify-center gap-1.5"
      >
        <Camera className="h-3.5 w-3.5" />
        触发 Savepoint
      </Button>
      {!isRunning && (
        <div className="mt-3 text-[10px] font-semibold text-slate-400 text-center">只有运行中的作业可以触发 Savepoint。</div>
      )}
    </div>
  );
}

function JobInfoPanel({ job }: { job: FlinkJob | null }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_8px_rgba(0,0,0,0.015)]">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2">
        <div className="text-xs font-bold text-slate-550">信息详情</div>
        <Badge tone={statusTone(job?.status)} className="text-[10px] font-bold uppercase tracking-wider">{job?.status || 'UNKNOWN'}</Badge>
      </div>
      <div className="mt-3 space-y-1 text-xs text-slate-600">
        <InfoRow label="作业 ID" value={job?.id ? String(job.id) : '-'} />
        <InfoRow label="Flink Job ID" value={job?.flinkJobId || '-'} />
        <InfoRow label="作业名称" value={job?.jobName || '-'} />
        <InfoRow label="作业类型" value={job?.jobType || '-'} />
        <InfoRow label="提交方式" value={job?.submitType || '-'} />
        <InfoRow label="执行模式" value={job?.executionMode || '-'} />
        <InfoRow label="创建时间" value={job?.createdAt || '-'} />
        <InfoRow label="更新时间" value={job?.updatedAt || '-'} />
      </div>
    </div>
  );
}

function SettingsPanel({
  draft,
  clusterList,
  groupOptions,
  onChange,
}: {
  draft: FlinkJobRequest;
  clusterList: Array<{ id?: number; clusterName?: string }>;
  groupOptions: string[];
  onChange: (value: FlinkJobRequest) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_8px_rgba(0,0,0,0.015)]">
      <div className="mb-3 text-xs font-bold text-slate-550 border-b border-slate-100 pb-2">作业参数配置</div>
      <div className="space-y-3">
        <Field label="作业名称" value={draft.jobName ?? ''} onChange={(event) => onChange({ ...draft, jobName: event.target.value })} />
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-500">所属目录</span>
          <select
            value={draft.jobGroup ?? ''}
            onChange={(event) => onChange({ ...draft, jobGroup: event.target.value })}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
          >
            <option value="">未分组</option>
            {groupOptions.map((group) => (
              <option key={group} value={group}>{group}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-500">作业类型</span>
          <select
            value={draft.jobType ?? 'SQL'}
            onChange={(event) => onChange({ ...draft, jobType: event.target.value as any })}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
          >
            <option value="SQL">SQL</option>
            <option value="JAR">JAR</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-500">运行集群</span>
          <select
            value={String(draft.clusterId ?? '')}
            onChange={(event) => onChange({ ...draft, clusterId: Number(event.target.value) || undefined })}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
          >
            <option value="">选择运行集群</option>
            {clusterList.map((cluster) => (
              <option key={cluster.id} value={cluster.id}>{cluster.clusterName}</option>
            ))}
          </select>
        </label>
        {draft.jobType === 'SQL' && (
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">提交方式</span>
            <select
              value={draft.submitType ?? 'REST'}
              onChange={(event) => onChange({ ...draft, submitType: event.target.value as any })}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
            >
              <option value="REST">REST API (RayFlow SQL Runner)</option>
              <option value="SQL_GATEWAY">SQL Gateway</option>
            </select>
          </label>
        )}
        <Field label="并行度" type="number" value={String(draft.parallelism ?? 1)} onChange={(event) => onChange({ ...draft, parallelism: Number(event.target.value) || 1 })} />
        <Field label="启动参数" value={draft.args ?? ''} onChange={(event) => onChange({ ...draft, args: event.target.value })} />
        <Field label="Savepoint 恢复路径" value={draft.savepointPath ?? ''} onChange={(event) => onChange({ ...draft, savepointPath: event.target.value })} />
        <Field label="描述" value={draft.description ?? ''} onChange={(event) => onChange({ ...draft, description: event.target.value })} />
      </div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-2 border-b border-slate-100/80 last:border-0 gap-4">
      <span className="text-[10px] font-bold text-slate-400 uppercase shrink-0 tracking-wider">{label}</span>
      <span className="text-xs font-semibold text-slate-700 break-all text-right select-all">{value}</span>
    </div>
  );
}
