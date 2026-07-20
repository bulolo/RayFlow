'use client';

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Activity, Cable, ListTree, Pause, Pencil, Play, RefreshCw, Rocket, RotateCcw, Search, Trash2, Unplug } from 'lucide-react';
import { customFetch } from '@/shared/api';
import { Button, ConfirmModal, Field, Modal, SelectField, Textarea } from '@/components/ui';
import { TablePagination } from '@/components/data-display/table-shell';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import {
  type DebeziumCdcJobFormState,
  type DebeziumConnectorFormState,
  connectionStatusLabel,
  emptyDebeziumCdcJobForm,
  emptyDebeziumConnectorForm,
  formatJsonObject,
  normalizeDebeziumCdcJobForm,
  normalizeDebeziumConnectorForm,
  validateJsonObject,
} from '@/features/resource-center/lib/resource-center-forms';
import { formatDateTime } from '@/features/resource-center/lib/resource-format';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from 'sonner';

type PageResponse<T> = {
  list?: T[];
};

type DebeziumConnector = DebeziumConnectorFormState & {
  id?: number;
  createdAt?: string;
  updatedAt?: string;
};

type DebeziumCdcJob = DebeziumCdcJobFormState & {
  id?: number;
  deployments?: DebeziumCdcJobDeployment[];
  createdAt?: string;
  updatedAt?: string;
};

type DebeziumCdcJobDeployment = {
  id?: number;
  jobId?: number;
  connectorId?: number;
  connectorName?: string;
  connectUrl?: string;
  remoteName?: string;
  deploymentStatus?: string;
  remoteState?: string;
  lastError?: string;
  deployedAt?: string;
  updatedAt?: string;
};

type DebeziumRemoteConnector = {
  name?: string;
  connectorClass?: string;
  type?: string;
  state?: string;
  workerId?: string;
  tasks?: DebeziumRemoteConnectorTask[];
};

type DebeziumRemoteConnectorTask = {
  id?: number;
  state?: string;
  workerId?: string;
  trace?: string;
};

const connectorQueryKey = ['debezium-connectors'];
const jobQueryKey = ['debezium-cdc-jobs'];
const debeziumConnectorTypeOptions = [
  { label: 'MySQL', value: 'mysql', connectorClass: 'io.debezium.connector.mysql.MySqlConnector' },
  { label: 'SQL Server', value: 'sqlserver', connectorClass: 'io.debezium.connector.sqlserver.SqlServerConnector' },
  { label: 'PostgreSQL', value: 'postgresql', connectorClass: 'io.debezium.connector.postgresql.PostgresConnector' },
  { label: 'Oracle', value: 'oracle', connectorClass: 'io.debezium.connector.oracle.OracleConnector' },
  { label: 'MongoDB', value: 'mongodb', connectorClass: 'io.debezium.connector.mongodb.MongoDbConnector' },
  { label: '自定义', value: 'custom', connectorClass: '' },
];

function listConnectors() {
  return customFetch<PageResponse<DebeziumConnector>>('/api/debezium/connectors?isPager=0&page=1&size=500');
}

function listJobs() {
  return customFetch<PageResponse<DebeziumCdcJob>>('/api/debezium/jobs?isPager=0&page=1&size=500');
}

function listRemoteConnectors(connectorId: number) {
  return customFetch<DebeziumRemoteConnector[]>(`/api/debezium/connectors/${connectorId}/remote-connectors`);
}

function operateRemoteConnector({ action, connectorId, name }: { action: 'pause' | 'resume' | 'restart' | 'delete'; connectorId: number; name: string }) {
  const encodedName = encodeURIComponent(name);
  if (action === 'delete') {
    return customFetch<boolean>(`/api/debezium/connectors/${connectorId}/remote-connectors/${encodedName}`, { method: 'DELETE' });
  }
  return customFetch<boolean>(`/api/debezium/connectors/${connectorId}/remote-connectors/${encodedName}:${action}`, { method: 'POST' });
}

function restartRemoteConnectorTask({ connectorId, name, taskId }: { connectorId: number; name: string; taskId: number }) {
  return customFetch<boolean>(`/api/debezium/connectors/${connectorId}/remote-connectors/${encodeURIComponent(name)}/tasks/${taskId}:restart`, { method: 'POST' });
}

function syncJobDeploymentStatus(jobId: number) {
  return customFetch<DebeziumCdcJob>(`/api/debezium/jobs/${jobId}:sync-deployment-status`, { method: 'POST' });
}

function syncAllJobDeploymentStatus() {
  return customFetch<PageResponse<DebeziumCdcJob>>('/api/debezium/jobs/sync-deployment-status', { method: 'POST' });
}

function uninstallJobDeployment({ jobId, connectorId }: { jobId: number; connectorId: number }) {
  return customFetch<boolean>(`/api/debezium/jobs/${jobId}:uninstall?connectorId=${connectorId}`, { method: 'POST' });
}

function uninstallableDeployments(job: DebeziumCdcJob | null) {
  return (job?.deployments ?? []).filter((deployment): deployment is DebeziumCdcJobDeployment & { connectorId: number } => (
    Boolean(deployment.connectorId) && (deployment.deploymentStatus ?? '').toUpperCase() !== 'UNINSTALLED'
  ));
}

function activeDeployments(job: DebeziumCdcJob | null) {
  return (job?.deployments ?? []).filter((deployment) => {
    const status = (deployment.deploymentStatus ?? '').toUpperCase();
    return status === 'DEPLOYED';
  });
}

function deploymentsForConnector(job: DebeziumCdcJob | null, connectorId?: number) {
  if (!connectorId) return job?.deployments ?? [];
  return (job?.deployments ?? []).filter((deployment) => deployment.connectorId === connectorId);
}

function uninstallableDeploymentsForConnector(job: DebeziumCdcJob | null, connectorId?: number) {
  return deploymentsForConnector(job, connectorId).filter((deployment): deployment is DebeziumCdcJobDeployment & { connectorId: number } => (
    Boolean(deployment.connectorId) && (deployment.deploymentStatus ?? '').toUpperCase() !== 'UNINSTALLED'
  ));
}

function deployableConnectors(job: DebeziumCdcJob | null, connectors: DebeziumConnector[]) {
  const deployedConnectorIds = new Set(activeDeployments(job).map((deployment) => deployment.connectorId).filter(Boolean));
  return connectors.filter((connector) => connector.id && !deployedConnectorIds.has(connector.id));
}

function findAssociatedJob(connectorId: number | undefined, remoteName: string | undefined, jobs: DebeziumCdcJob[]) {
  if (!connectorId || !remoteName) {
    return undefined;
  }
  return jobs.find((job) => (job.deployments ?? []).some((deployment) => (
    deployment.connectorId === connectorId && (deployment.remoteName ?? job.jobName) === remoteName
  )));
}

export function DebeziumConnectorsPanel() {
  const connectors = useQuery({ queryKey: connectorQueryKey, queryFn: listConnectors, refetchOnMount: 'always' });
  const jobs = useQuery({ queryKey: jobQueryKey, queryFn: listJobs, refetchOnMount: 'always' });
  const createConnector = useMutation({ mutationFn: (data: DebeziumConnectorFormState) => customFetch('/api/debezium/connectors', { method: 'POST', body: JSON.stringify(data) }) });
  const updateConnector = useMutation({ mutationFn: ({ id, data }: { id: number; data: DebeziumConnectorFormState }) => customFetch(`/api/debezium/connectors/${id}`, { method: 'PUT', body: JSON.stringify(data) }) });
  const deleteConnector = useMutation({ mutationFn: (id: number) => customFetch(`/api/debezium/connectors/${id}`, { method: 'DELETE' }) });
  const checkConnector = useMutation({ mutationFn: (id: number) => customFetch<boolean>(`/api/debezium/connectors/${id}:check`, { method: 'POST' }) });
  const createJob = useMutation({ mutationFn: (data: DebeziumCdcJobFormState) => customFetch('/api/debezium/jobs', { method: 'POST', body: JSON.stringify(data) }) });
  const updateJob = useMutation({ mutationFn: ({ id, data }: { id: number; data: DebeziumCdcJobFormState }) => customFetch(`/api/debezium/jobs/${id}`, { method: 'PUT', body: JSON.stringify(data) }) });
  const deleteJob = useMutation({ mutationFn: (id: number) => customFetch(`/api/debezium/jobs/${id}`, { method: 'DELETE' }) });
  const deployJob = useMutation({ mutationFn: ({ jobId, connectorId }: { jobId: number; connectorId: number }) => customFetch<boolean>(`/api/debezium/jobs/${jobId}:deploy?connectorId=${connectorId}`, { method: 'POST' }) });
  const uninstallJob = useMutation({ mutationFn: uninstallJobDeployment });
  const syncJobStatus = useMutation({ mutationFn: syncJobDeploymentStatus });
  const syncAllJobStatus = useMutation({ mutationFn: syncAllJobDeploymentStatus });
  const remoteConnectorAction = useMutation({ mutationFn: operateRemoteConnector });
  const remoteTaskRestart = useMutation({ mutationFn: restartRemoteConnectorTask });
  const connectorRows = useMemo(() => connectors.data?.list ?? [], [connectors.data?.list]);
  const jobRows = useMemo(() => jobs.data?.list ?? [], [jobs.data?.list]);
  const [connectorKeyword, setConnectorKeyword] = useState('');
  const [jobKeyword, setJobKeyword] = useState('');
  const [connectorPage, setConnectorPage] = useState(1);
  const [connectorPageSize, setConnectorPageSize] = useState(10);
  const [connectorCreateOpen, setConnectorCreateOpen] = useState(false);
  const [jobCreateOpen, setJobCreateOpen] = useState(false);
  const [editingConnector, setEditingConnector] = useState<DebeziumConnector | null>(null);
  const [editingJob, setEditingJob] = useState<DebeziumCdcJob | null>(null);
  const [viewingDeploymentJob, setViewingDeploymentJob] = useState<DebeziumCdcJob | null>(null);
  const [viewingRemoteConnector, setViewingRemoteConnector] = useState<DebeziumConnector | null>(null);
  const [pendingDeployJob, setPendingDeployJob] = useState<DebeziumCdcJob | null>(null);
  const [deployConnectorId, setDeployConnectorId] = useState('');
  const [pendingUninstallJob, setPendingUninstallJob] = useState<DebeziumCdcJob | null>(null);
  const [uninstallConnectorId, setUninstallConnectorId] = useState('');
  const [pendingDeleteConnector, setPendingDeleteConnector] = useState<DebeziumConnector | null>(null);
  const [pendingDeleteJob, setPendingDeleteJob] = useState<DebeziumCdcJob | null>(null);
  const [pendingRemoteDeleteName, setPendingRemoteDeleteName] = useState<string | null>(null);
  const [connectorForm, setConnectorForm] = useState<DebeziumConnectorFormState>(emptyDebeziumConnectorForm);
  const [jobForm, setJobForm] = useState<DebeziumCdcJobFormState>(emptyDebeziumCdcJobForm);
  const [detailTab, setDetailTab] = useState<'remote' | 'jobs'>('remote');
  const remoteConnectors = useQuery({
    queryKey: ['debezium-remote-connectors', viewingRemoteConnector?.id],
    queryFn: () => listRemoteConnectors(viewingRemoteConnector?.id ?? 0),
    enabled: Boolean(viewingRemoteConnector?.id),
  });
  const saving =
    createConnector.isPending ||
    updateConnector.isPending ||
    deleteConnector.isPending ||
    checkConnector.isPending ||
    createJob.isPending ||
    updateJob.isPending ||
    deleteJob.isPending ||
    deployJob.isPending ||
    uninstallJob.isPending ||
    syncJobStatus.isPending ||
    syncAllJobStatus.isPending ||
    remoteConnectorAction.isPending ||
    remoteTaskRestart.isPending;
  const initialLoading =
    (!connectors.data && (connectors.isLoading || connectors.isFetching)) ||
    (!jobs.data && (jobs.isLoading || jobs.isFetching));
  const failedDeploymentCount = jobRows.reduce((total, row) => total + (row.deployments ?? []).filter((deployment) => (deployment.deploymentStatus ?? '').toUpperCase() === 'FAILED').length, 0);
  const selectedConnectorDeployedJobCount = jobRows.filter((job) => viewingRemoteConnector?.id && (job.deployments ?? []).some((deployment) => (
    deployment.connectorId === viewingRemoteConnector.id && (deployment.deploymentStatus ?? '').toUpperCase() === 'DEPLOYED'
  ))).length;

  const filteredConnectors = useMemo(() => {
    const keyword = connectorKeyword.trim().toLowerCase();
    if (!keyword) return connectorRows;
    return connectorRows.filter((row) => [row.connectorName, row.connectUrl, row.status, row.description].join(' ').toLowerCase().includes(keyword));
  }, [connectorKeyword, connectorRows]);
  const filteredJobs = useMemo(() => {
    const keyword = jobKeyword.trim().toLowerCase();
    if (!keyword) return jobRows;
    return jobRows.filter((row) => [row.jobName, connectorClassDisplayName(row.connectorClass), row.connectorClass, row.status, row.description].join(' ').toLowerCase().includes(keyword));
  }, [jobKeyword, jobRows]);
  const connectorPageCount = Math.max(1, Math.ceil(filteredConnectors.length / connectorPageSize));
  const currentConnectorPage = Math.min(connectorPage, connectorPageCount);
  const paginatedConnectors = useMemo(
    () => filteredConnectors.slice((currentConnectorPage - 1) * connectorPageSize, currentConnectorPage * connectorPageSize),
    [connectorPageSize, currentConnectorPage, filteredConnectors],
  );

  async function refetchAll() {
    await Promise.all([connectors.refetch(), jobs.refetch()]);
  }

  function openCreateConnector() {
    setConnectorForm(emptyDebeziumConnectorForm);
    setConnectorCreateOpen(true);
  }

  function openEditConnector(connector: DebeziumConnector) {
    setConnectorForm({
      connectorName: connector.connectorName ?? '',
      connectUrl: connector.connectUrl ?? '',
      description: connector.description ?? '',
      status: connector.status ?? 'ACTIVE',
    });
    setEditingConnector(connector);
  }

  function openCreateJob() {
    setJobForm(emptyDebeziumCdcJobForm);
    setJobCreateOpen(true);
  }

  function openEditJob(job: DebeziumCdcJob) {
    setJobForm({
      jobName: job.jobName ?? '',
      connectorClass: job.connectorClass ?? '',
      config: formatJsonObject(job.config),
      description: job.description ?? '',
      status: job.status ?? 'ACTIVE',
    });
    setEditingJob(job);
  }

  async function handleCreateConnector() {
    try {
      await createConnector.mutateAsync(normalizeDebeziumConnectorForm(connectorForm));
      toast.success(`Debezium 连接器「${connectorForm.connectorName}」已添加`);
      setConnectorCreateOpen(false);
      await refetchAll();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Debezium 连接器失败'));
    }
  }

  async function handleUpdateConnector() {
    if (!editingConnector?.id) return;
    try {
      await updateConnector.mutateAsync({ id: editingConnector.id, data: normalizeDebeziumConnectorForm(connectorForm) });
      toast.success(`Debezium 连接器「${connectorForm.connectorName}」已更新`);
      setEditingConnector(null);
      await refetchAll();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Debezium 连接器失败'));
    }
  }

  async function handleDeleteConnector() {
    if (!pendingDeleteConnector?.id) return;
    try {
      await deleteConnector.mutateAsync(pendingDeleteConnector.id);
      toast.success(`Debezium 连接器「${pendingDeleteConnector.connectorName}」已删除`);
      setPendingDeleteConnector(null);
      await refetchAll();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Debezium 连接器失败'));
    }
  }

  async function handleCheckConnector(connector: DebeziumConnector) {
    if (!connector.id) return;
    try {
      const ok = await checkConnector.mutateAsync(connector.id);
      await connectors.refetch();
      if (ok) {
        toast.success(`Debezium 连接器「${connector.connectorName}」连通正常`);
        return;
      }
      toast.error(`Debezium 连接器「${connector.connectorName}」不可用`);
    } catch (error) {
      await connectors.refetch();
      toast.error(getErrorMessage(error, '检测 Debezium 连接器失败'));
    }
  }

  async function handleCreateJob() {
    try {
      await createJob.mutateAsync(normalizeDebeziumCdcJobForm(jobForm));
      toast.success(`部署作业「${jobForm.jobName}」已添加`);
      setJobCreateOpen(false);
      await jobs.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加部署作业失败'));
    }
  }

  async function handleUpdateJob() {
    if (!editingJob?.id) return;
    try {
      await updateJob.mutateAsync({ id: editingJob.id, data: normalizeDebeziumCdcJobForm(jobForm) });
      toast.success(`部署作业「${jobForm.jobName}」已更新`);
      setEditingJob(null);
      await jobs.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新部署作业失败'));
    }
  }

  async function handleDeleteJob() {
    if (!pendingDeleteJob?.id) return;
    try {
      await deleteJob.mutateAsync(pendingDeleteJob.id);
      toast.success(`部署作业「${pendingDeleteJob.jobName}」已删除`);
      setPendingDeleteJob(null);
      await jobs.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除部署作业失败'));
    }
  }

  function openDeployJob(job: DebeziumCdcJob) {
    const availableConnectors = deployableConnectors(job, connectorRows);
    if (!availableConnectors.length) {
      toast.error(`部署作业「${job.jobName ?? ''}」已部署到全部 Debezium 连接器，请先卸载目标 Debezium 连接器后再重新部署`);
      return;
    }
    setPendingDeployJob(job);
    setDeployConnectorId(String(availableConnectors[0]?.id ?? ''));
  }

  function openDeployJobToConnector(job: DebeziumCdcJob, connector?: DebeziumConnector | null) {
    if (!connector?.id) {
      openDeployJob(job);
      return;
    }
    const availableConnectors = deployableConnectors(job, connectorRows);
    if (!availableConnectors.some((item) => item.id === connector.id)) {
      toast.error(`部署作业「${job.jobName ?? ''}」已部署到当前 Debezium 连接器，请先卸载后再重新部署`);
      return;
    }
    setPendingDeployJob(job);
    setDeployConnectorId(String(connector.id));
  }

  function openUninstallJobFromConnector(job: DebeziumCdcJob, connector?: DebeziumConnector | null) {
    const deployments = connector?.id ? uninstallableDeploymentsForConnector(job, connector.id) : uninstallableDeployments(job);
    setPendingUninstallJob(job);
    setUninstallConnectorId(String(deployments[0]?.connectorId ?? ''));
  }

  async function handleDeployJob() {
    const jobId = pendingDeployJob?.id;
    const connectorId = Number(deployConnectorId);
    if (!jobId || !connectorId) return;
    const connector = deployableConnectors(pendingDeployJob, connectorRows).find((row) => row.id === connectorId);
    if (!connector) {
      toast.error('该部署作业已部署到所选 Debezium 连接器，请先卸载后再重新部署');
      return;
    }
    try {
      const ok = await deployJob.mutateAsync({ jobId, connectorId });
      await jobs.refetch();
      if (ok) {
        toast.success(`部署作业「${pendingDeployJob?.jobName ?? ''}」已部署到 ${connector?.connectorName ?? 'Kafka Connect'}`);
        setPendingDeployJob(null);
        return;
      }
      toast.error(`部署作业「${pendingDeployJob?.jobName ?? ''}」部署失败`);
    } catch (error) {
      await jobs.refetch();
      toast.error(getErrorMessage(error, '部署作业失败'));
    }
  }

  async function handleUninstallJob() {
    const jobId = pendingUninstallJob?.id;
    const connectorId = Number(uninstallConnectorId);
    if (!jobId || !connectorId) return;
    const deployment = uninstallableDeployments(pendingUninstallJob).find((item) => item.connectorId === connectorId);
    try {
      const ok = await uninstallJob.mutateAsync({ jobId, connectorId });
      await jobs.refetch();
      if (ok) {
        toast.success(`部署作业「${pendingUninstallJob?.jobName ?? ''}」已从 ${deployment?.connectorName ?? deployment?.connectUrl ?? 'Debezium Connect'} 卸载`);
        setPendingUninstallJob(null);
        return;
      }
      toast.error(`部署作业「${pendingUninstallJob?.jobName ?? ''}」卸载失败`);
    } catch (error) {
      await jobs.refetch();
      toast.error(getErrorMessage(error, '卸载部署作业失败'));
    }
  }

  async function handleSyncJobDeploymentStatus(job: DebeziumCdcJob) {
    if (!job.id) return;
    try {
      await syncJobStatus.mutateAsync(job.id);
      await jobs.refetch();
      toast.success(`部署作业「${job.jobName}」部署状态已同步`);
    } catch (error) {
      toast.error(getErrorMessage(error, '同步部署作业状态失败'));
    }
  }

  async function handleSyncAllJobDeploymentStatus() {
    try {
      await syncAllJobStatus.mutateAsync();
      await jobs.refetch();
      toast.success('全部部署作业状态已同步');
    } catch (error) {
      toast.error(getErrorMessage(error, '一键同步部署作业状态失败'));
    }
  }

  async function handleRemoteConnectorAction(action: 'pause' | 'resume' | 'restart' | 'delete', name?: string) {
    const connectorId = viewingRemoteConnector?.id;
    if (!connectorId || !name) return;
    const actionLabel = remoteActionLabel(action);
    try {
      const ok = await remoteConnectorAction.mutateAsync({ action, connectorId, name });
      await remoteConnectors.refetch();
      if (ok) {
        toast.success(`远端任务「${name}」${actionLabel}成功`);
        return;
      }
      toast.error(`远端任务「${name}」${actionLabel}失败`);
    } catch (error) {
      await remoteConnectors.refetch();
      toast.error(getErrorMessage(error, `远端任务${actionLabel}失败`));
    }
  }

  async function handleRestartRemoteTask(name: string | undefined, taskId: number | undefined) {
    const connectorId = viewingRemoteConnector?.id;
    if (!connectorId || !name || taskId === undefined) return;
    try {
      const ok = await remoteTaskRestart.mutateAsync({ connectorId, name, taskId });
      await remoteConnectors.refetch();
      if (ok) {
        toast.success(`task ${taskId} 重启成功`);
        return;
      }
      toast.error(`task ${taskId} 重启失败`);
    } catch (error) {
      await remoteConnectors.refetch();
      toast.error(getErrorMessage(error, '重启 task 失败'));
    }
  }

  async function handleConfirmRemoteConnectorDelete() {
    if (!pendingRemoteDeleteName) return;
    await handleRemoteConnectorAction('delete', pendingRemoteDeleteName);
    setPendingRemoteDeleteName(null);
  }

  return (
    initialLoading ? <ResourcePanelSkeleton rows={8} /> :
    <div className="grid gap-3">
      <div className="overflow-hidden border border-border-subtle bg-white">
        <div className="border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-4 py-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Cable className="h-4 w-4 text-primary" />
                <h3 className="text-base font-bold text-foreground">Debezium CDC</h3>
              </div>
              <p className="mt-0.5 text-xs font-medium text-muted-foreground">维护 Debezium 连接器和 CDC 部署作业。</p>
            </div>
          </div>
        </div>

          <div className="min-w-0">
            <div className="flex flex-col gap-2 border-b border-border-subtle px-4 py-2 md:flex-row md:items-center md:justify-between">
              <SearchInput
                onChange={(value) => {
                  setConnectorKeyword(value);
                  setConnectorPage(1);
                }}
                placeholder="搜索 Debezium 连接器名称、地址或描述"
                value={connectorKeyword}
              />
              <Button size="sm" className="h-8" variant="primary" onClick={openCreateConnector}>添加 Debezium 连接器</Button>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.45fr)_minmax(0,0.7fr)_12rem] gap-3 border-b border-border-subtle bg-slate-50 px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">
              <span>名称</span>
              <span>Kafka Connect 地址</span>
              <span className="text-right">状态</span>
              <span>更新时间</span>
              <span className="text-right">操作</span>
            </div>
            {paginatedConnectors.length ? (
              paginatedConnectors.map((row) => (
                <div key={row.id} className="grid cursor-pointer grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.45fr)_minmax(0,0.7fr)_12rem] items-center gap-3 border-b border-border-subtle px-4 py-2.5 text-xs transition hover:bg-slate-50/70" onClick={() => setViewingRemoteConnector(row)}>
                  <div className="min-w-0">
                    <div className="truncate font-bold text-slate-900" title={row.connectorName}>{row.connectorName}</div>
                    {row.description ? <div className="mt-0.5 truncate text-[11px] font-medium text-slate-400" title={row.description}>{row.description}</div> : null}
                  </div>
                  <span className="min-w-0 truncate font-medium text-slate-600" title={row.connectUrl}>{row.connectUrl}</span>
                  <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.status)} /></span>
                  <span className="min-w-0 truncate text-[11px] font-medium text-slate-500" title={formatDateTime(row.updatedAt)}>{formatDateTime(row.updatedAt)}</span>
                  <span className="flex justify-end gap-1.5" onClick={(event) => event.stopPropagation()}>
                    <ResourceActionButton disabled={!row.id} label="详情" onClick={() => setViewingRemoteConnector(row)}><ListTree className="h-3.5 w-3.5" /></ResourceActionButton>
                    <ResourceActionButton disabled={saving} label="检测服务" onClick={() => void handleCheckConnector(row)}><Activity className="h-3.5 w-3.5" /></ResourceActionButton>
                    <ResourceActionButton label="编辑" onClick={() => openEditConnector(row)}><Pencil className="h-3.5 w-3.5" /></ResourceActionButton>
                    <ResourceActionButton tone="danger" label="删除" onClick={() => setPendingDeleteConnector(row)}><Trash2 className="h-3.5 w-3.5" /></ResourceActionButton>
                  </span>
                </div>
              ))
            ) : (
              <EmptyRow message={connectorRows.length === 0 ? '暂无 Debezium 连接器，请先添加 Kafka Connect 地址。' : '没有匹配的 Debezium 连接器'} />
            )}
            <TablePagination
              disabled={connectors.isFetching || saving}
              end={Math.min(currentConnectorPage * connectorPageSize, filteredConnectors.length)}
              onPageChange={setConnectorPage}
              onPageSizeChange={(size) => {
                setConnectorPage(1);
                setConnectorPageSize(size);
              }}
              page={currentConnectorPage}
              pageCount={connectorPageCount}
              pageSize={connectorPageSize}
              start={filteredConnectors.length === 0 ? 0 : (currentConnectorPage - 1) * connectorPageSize + 1}
              total={filteredConnectors.length}
            />
          </div>
      </div>

      <DebeziumConnectorFormModal disabled={saving} form={connectorForm} onFormChange={setConnectorForm} onOpenChange={setConnectorCreateOpen} onSubmit={handleCreateConnector} open={connectorCreateOpen} submitLabel="添加" title="添加 Debezium 连接器" />
      <DebeziumConnectorFormModal disabled={saving} form={connectorForm} onFormChange={setConnectorForm} onOpenChange={(open) => { if (!open) setEditingConnector(null); }} onSubmit={handleUpdateConnector} open={Boolean(editingConnector)} submitLabel="保存" title={`编辑 ${editingConnector?.connectorName ?? ''}`} />
      <DebeziumCdcJobFormModal disabled={saving} form={jobForm} onFormChange={setJobForm} onOpenChange={setJobCreateOpen} onSubmit={handleCreateJob} open={jobCreateOpen} submitLabel="添加" title="添加部署作业" />
      <DebeziumCdcJobFormModal disabled={saving} form={jobForm} onFormChange={setJobForm} onOpenChange={(open) => { if (!open) setEditingJob(null); }} onSubmit={handleUpdateJob} open={Boolean(editingJob)} submitLabel="保存" title={`编辑 ${editingJob?.jobName ?? ''}`} />
      <RemoteConnectorsModal
        actionDisabled={saving}
        connector={viewingRemoteConnector}
        connectorRows={connectorRows}
        data={remoteConnectors.data ?? []}
        detailTab={detailTab}
        error={remoteConnectors.error}
        failedDeploymentCount={failedDeploymentCount}
        filteredJobs={filteredJobs}
        jobKeyword={jobKeyword}
        jobRows={jobRows}
        jobs={jobRows}
        loading={remoteConnectors.isLoading || remoteConnectors.isFetching}
        onAction={(action, name) => {
          if (action === 'delete') {
            setPendingRemoteDeleteName(name ?? null);
            return;
          }
          void handleRemoteConnectorAction(action, name);
        }}
        onCreateJob={openCreateJob}
        onDeleteJob={setPendingDeleteJob}
        onDeployJob={(job) => openDeployJobToConnector(job, viewingRemoteConnector)}
        onDetailTabChange={setDetailTab}
        onEditJob={openEditJob}
        onJobKeywordChange={setJobKeyword}
        onJobStatusSync={(job) => void handleSyncJobDeploymentStatus(job)}
        onClose={() => setViewingRemoteConnector(null)}
        onRefresh={() => void remoteConnectors.refetch()}
        onRestartTask={(name, taskId) => void handleRestartRemoteTask(name, taskId)}
        onSyncAllJobs={() => void handleSyncAllJobDeploymentStatus()}
        onUninstallJob={(job) => openUninstallJobFromConnector(job, viewingRemoteConnector)}
        onViewDeploymentJob={setViewingDeploymentJob}
        saving={saving}
        selectedConnectorDeployedJobCount={selectedConnectorDeployedJobCount}
      />
      <DeployCdcJobModal connectors={deployableConnectors(pendingDeployJob, connectorRows)} disabled={saving} job={pendingDeployJob} onClose={() => setPendingDeployJob(null)} onConnectorChange={setDeployConnectorId} onSubmit={handleDeployJob} selectedConnectorId={deployConnectorId} />
      <DeploymentDetailsModal job={viewingDeploymentJob} onClose={() => setViewingDeploymentJob(null)} />
      <UninstallCdcJobModal
        deployments={uninstallableDeployments(pendingUninstallJob)}
        disabled={saving}
        job={pendingUninstallJob}
        onClose={() => setPendingUninstallJob(null)}
        onConnectorChange={setUninstallConnectorId}
        onSubmit={handleUninstallJob}
        selectedConnectorId={uninstallConnectorId}
      />
      <ConfirmModal confirmLabel="删除" description={`删除后将移除 Debezium 连接器「${pendingDeleteConnector?.connectorName ?? ''}」。`} onClose={() => setPendingDeleteConnector(null)} onConfirm={handleDeleteConnector} open={Boolean(pendingDeleteConnector)} title="删除 Debezium 连接器" tone="danger" />
      <ConfirmModal confirmLabel="删除" description={`删除后将移除部署作业「${pendingDeleteJob?.jobName ?? ''}」。`} onClose={() => setPendingDeleteJob(null)} onConfirm={handleDeleteJob} open={Boolean(pendingDeleteJob)} title="删除部署作业" tone="danger" />
      <ConfirmModal
        confirmLabel="卸载"
        description={`将从 ${viewingRemoteConnector?.connectorName ?? '当前 Debezium 连接器'} 卸载远端任务「${pendingRemoteDeleteName ?? ''}」。RayFlow 内的部署作业不会删除。`}
        onClose={() => setPendingRemoteDeleteName(null)}
        onConfirm={handleConfirmRemoteConnectorDelete}
        open={Boolean(pendingRemoteDeleteName)}
        title="卸载 Debezium Connect 任务"
        tone="danger"
      />
    </div>
  );
}

function DebeziumCompactTabButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-bold transition ${
        active ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-800'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

function SearchInput({ onChange, placeholder, value }: { onChange: (value: string) => void; placeholder: string; value: string }) {
  return (
    <div className="relative max-w-sm">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-8 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-xs font-semibold placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
      />
    </div>
  );
}

function EmptyRow({ message }: { message: string }) {
  return <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">{message}</div>;
}

function DebeziumDeploymentJobsPanel({
  connector,
  connectorRows,
  failedDeploymentCount,
  filteredJobs,
  jobKeyword,
  jobs,
  onCreateJob,
  onDeleteJob,
  onDeployJob,
  onEditJob,
  onJobKeywordChange,
  onJobStatusSync,
  onSyncAllJobs,
  onUninstallJob,
  onViewDeploymentJob,
  saving,
}: {
  connector: DebeziumConnector | null;
  connectorRows: DebeziumConnector[];
  failedDeploymentCount: number;
  filteredJobs: DebeziumCdcJob[];
  jobKeyword: string;
  jobs: DebeziumCdcJob[];
  onCreateJob: () => void;
  onDeleteJob: (job: DebeziumCdcJob) => void;
  onDeployJob: (job: DebeziumCdcJob) => void;
  onEditJob: (job: DebeziumCdcJob) => void;
  onJobKeywordChange: (value: string) => void;
  onJobStatusSync: (job: DebeziumCdcJob) => void;
  onSyncAllJobs: () => void;
  onUninstallJob: (job: DebeziumCdcJob) => void;
  onViewDeploymentJob: (job: DebeziumCdcJob) => void;
  saving: boolean;
}) {
  const connectorId = connector?.id;
  const visibleJobs = filteredJobs;

  return (
    <div className="min-w-0">
      <div className="flex flex-col gap-2 border border-border-subtle bg-white px-3 py-2 md:flex-row md:items-center md:justify-between">
        <SearchInput onChange={onJobKeywordChange} placeholder="搜索部署作业、描述或连接器类型" value={jobKeyword} />
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-500">
            失败 {failedDeploymentCount}
          </span>
          <Button size="sm" className="h-8" disabled={saving || !connectorRows.length || !jobs.length} onClick={onSyncAllJobs}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" />
            一键同步状态
          </Button>
          <Button size="sm" className="h-8" variant="primary" onClick={onCreateJob}>添加部署作业</Button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="min-w-[1120px]">
          <div className="grid grid-cols-[minmax(20rem,1.6fr)_8rem_minmax(18rem,1.2fr)_9rem_17rem] gap-3 border-b border-border-subtle bg-slate-50 px-4 py-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">
            <span>作业名称</span>
            <span>连接器类型</span>
            <span>当前连接部署</span>
            <span>更新时间</span>
            <span className="text-right">操作</span>
          </div>
          {visibleJobs.length ? visibleJobs.map((row) => {
            const deployments = deploymentsForConnector(row, connectorId);
            const hasUninstallableDeployment = uninstallableDeploymentsForConnector(row, connectorId).length > 0;
            const hasDeployableConnector = connectorId ? deployableConnectors(row, connectorRows).some((item) => item.id === connectorId) : deployableConnectors(row, connectorRows).length > 0;
            return (
              <div key={row.id} className="grid grid-cols-[minmax(20rem,1.6fr)_8rem_minmax(18rem,1.2fr)_9rem_17rem] items-center gap-3 border-b border-border-subtle px-4 py-2.5 text-xs transition hover:bg-slate-50/70">
                <div className="min-w-0">
                  <div className="truncate font-bold text-slate-900" title={row.jobName}>{row.jobName}</div>
                  {row.description ? <div className="mt-0.5 truncate text-[11px] font-medium text-slate-400" title={row.description}>{row.description}</div> : null}
                </div>
                <span className="min-w-0 truncate font-semibold text-slate-600" title={connectorClassDisplayName(row.connectorClass)}>{connectorClassDisplayName(row.connectorClass)}</span>
                <DeploymentSummary deployments={deployments} />
                <span className="min-w-0 truncate text-[11px] font-medium text-slate-500" title={formatDateTime(row.updatedAt)}>{formatDateTime(row.updatedAt)}</span>
                <span className="flex justify-end gap-1.5">
                  <ResourceActionButton disabled={saving || row.status === 'INACTIVE' || !hasDeployableConnector} label={hasDeployableConnector ? '部署到当前连接器' : '已部署到当前连接器'} onClick={() => onDeployJob(row)}><Rocket className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton disabled={saving || !hasUninstallableDeployment} label="从当前连接器卸载" onClick={() => onUninstallJob(row)}><Unplug className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton disabled={saving || !connectorRows.length} label="同步状态" onClick={() => onJobStatusSync(row)}><RefreshCw className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton disabled={!row.deployments?.length} label="部署详情" onClick={() => onViewDeploymentJob(row)}><ListTree className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton label="编辑" onClick={() => onEditJob(row)}><Pencil className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton tone="danger" label="删除" onClick={() => onDeleteJob(row)}><Trash2 className="h-3.5 w-3.5" /></ResourceActionButton>
                </span>
              </div>
            );
          }) : (
            <EmptyRow message={jobs.length === 0 ? '暂无部署作业，请先添加配置。' : '没有匹配的部署作业'} />
          )}
        </div>
      </div>
    </div>
  );
}

function DeploymentSummary({ deployments }: { deployments: DebeziumCdcJobDeployment[] }) {
  if (!deployments.length) {
    return <span className="text-xs font-semibold text-slate-400">未部署</span>;
  }
  const visibleDeployments = deployments.slice(0, 2);
  const extraCount = deployments.length - visibleDeployments.length;
  return (
    <div className="grid gap-1">
      {visibleDeployments.map((deployment) => (
        <div key={deployment.id ?? `${deployment.connectorId}-${deployment.remoteName}`} className="min-w-0">
          <DeploymentStatusBadge status={deployment.deploymentStatus} />
          <div className="mt-0.5 truncate text-[11px] font-semibold text-slate-400" title={deployment.connectUrl}>
            {deployment.connectorName ?? deployment.connectUrl ?? '未知服务'}
          </div>
        </div>
      ))}
      {extraCount > 0 ? <div className="text-[11px] font-semibold text-slate-400">另有 {extraCount} 个部署</div> : null}
    </div>
  );
}

function DeploymentStatusBadge({ status }: { status?: string }) {
  const normalized = (status ?? '').toUpperCase();
  const className = normalized === 'DEPLOYED'
    ? 'border-blue-200 bg-blue-50 text-blue-700'
    : normalized === 'FAILED'
      ? 'border-red-200 bg-red-50 text-red-700'
      : normalized === 'UNINSTALLED'
        ? 'border-slate-200 bg-slate-50 text-slate-600'
        : 'border-amber-200 bg-amber-50 text-amber-700';
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${className}`}>{deploymentStatusLabel(status)}</span>;
}

function InfoTile({ label, value }: { label: string; value?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 break-all text-xs font-semibold text-slate-600">{value || '-'}</div>
    </div>
  );
}

function AssociatedJobBadge({ job }: { job?: DebeziumCdcJob }) {
  if (!job) {
    return <span className="inline-flex w-fit rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-500">外部任务</span>;
  }
  return (
    <span className="min-w-0">
      <span className="inline-flex max-w-full rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700">
        <span className="truncate">{job.jobName}</span>
      </span>
    </span>
  );
}

function DebeziumConnectorFormModal({
  disabled,
  form,
  onFormChange,
  onOpenChange,
  onSubmit,
  open,
  submitLabel,
  title,
}: {
  disabled?: boolean;
  form: DebeziumConnectorFormState;
  onFormChange: (form: DebeziumConnectorFormState) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const canSubmit = Boolean(form.connectorName.trim() && form.connectUrl.trim());

  return (
    <Modal disabled={disabled} submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="服务名称" value={form.connectorName} onChange={(event) => onFormChange({ ...form, connectorName: event.target.value })} placeholder="connect-dev" required error={open && !form.connectorName.trim() ? '请输入服务名称' : undefined} />
        <Field label="Kafka Connect 地址" value={form.connectUrl} onChange={(event) => onFormChange({ ...form, connectUrl: event.target.value })} placeholder="http://kafka-connect:8083" required error={open && !form.connectUrl.trim() ? '请输入 Kafka Connect 地址' : undefined} />
        <SelectField
          label="状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
            { label: '不可用', value: 'UNREACHABLE' },
          ]}
        />
        <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="开发环境 Kafka Connect" />
      </div>
    </Modal>
  );
}

function DebeziumCdcJobFormModal({
  disabled,
  form,
  onFormChange,
  onOpenChange,
  onSubmit,
  open,
  submitLabel,
  title,
}: {
  disabled?: boolean;
  form: DebeziumCdcJobFormState;
  onFormChange: (form: DebeziumCdcJobFormState) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const configError = open ? validateJsonObject(form.config) : undefined;
  const canSubmit = Boolean(form.jobName.trim() && form.connectorClass.trim() && form.config.trim() && !configError);
  const selectedConnectorType = debeziumConnectorTypeOptions.find((option) => option.connectorClass && option.connectorClass === form.connectorClass)?.value ?? 'custom';

  return (
    <Modal disabled={disabled} size="xl" submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="作业名称" value={form.jobName} onChange={(event) => onFormChange({ ...form, jobName: event.target.value })} placeholder="mysql-inventory" required error={open && !form.jobName.trim() ? '请输入部署作业名称' : undefined} />
        <SelectField
          label="连接器类型"
          value={selectedConnectorType}
          onValueChange={(value) => {
            const option = debeziumConnectorTypeOptions.find((item) => item.value === value);
            onFormChange({ ...form, connectorClass: option?.connectorClass ?? '' });
          }}
          required
          options={debeziumConnectorTypeOptions.map((option) => ({ label: option.label, value: option.value }))}
        />
        <div className="md:col-span-2">
          {selectedConnectorType === 'custom' ? (
            <Field label="自定义连接器类名" value={form.connectorClass} onChange={(event) => onFormChange({ ...form, connectorClass: event.target.value })} placeholder="io.debezium.connector.mysql.MySqlConnector" required error={open && !form.connectorClass.trim() ? '请输入连接器类名' : undefined} />
          ) : (
            <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
              <div className="text-xs font-bold text-muted-foreground">连接器驱动</div>
              <div className="mt-1 text-sm font-semibold text-slate-700">将使用 {connectorClassDisplayName(form.connectorClass)} Debezium 连接器</div>
            </div>
          )}
        </div>
        <SelectField
          label="作业状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="MySQL inventory 部署作业" />
        <div className="md:col-span-2">
          <Textarea
            className="min-h-72 font-mono text-xs"
            error={configError || (open && !form.config.trim() ? '请输入部署配置 JSON' : undefined)}
            hint="后端会自动写入作业名称和连接器类型。这里填写 Kafka Connect 配置 JSON 对象。"
            label="部署配置 JSON"
            onChange={(event) => onFormChange({ ...form, config: event.target.value })}
            required
            value={form.config}
          />
        </div>
      </div>
    </Modal>
  );
}

function DeployCdcJobModal({
  connectors,
  disabled,
  job,
  onClose,
  onConnectorChange,
  onSubmit,
  selectedConnectorId,
}: {
  connectors: DebeziumConnector[];
  disabled?: boolean;
  job: DebeziumCdcJob | null;
  onClose: () => void;
  onConnectorChange: (value: string) => void;
  onSubmit: () => void;
  selectedConnectorId: string;
}) {
  return (
    <Modal
      disabled={disabled}
      onOpenChange={(open) => { if (!open) onClose(); }}
      onSubmit={onSubmit}
      open={Boolean(job)}
      submitDisabled={disabled || !selectedConnectorId}
      submitLabel="部署"
      title={`部署作业${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      <div className="grid gap-4">
        <SelectField
          label="目标 Debezium 连接器"
          value={selectedConnectorId}
          onValueChange={onConnectorChange}
          required
          options={connectors.filter((connector): connector is DebeziumConnector & { id: number } => Boolean(connector.id)).map((connector) => ({
            label: `${connector.connectorName} · ${connector.connectUrl}`,
            value: String(connector.id),
          }))}
        />
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold leading-5 text-amber-800">
          部署后会在所选 Debezium 连接器上创建同名 connector；该作业当前已部署的 Debezium 连接器不会出现在这里。
        </div>
      </div>
    </Modal>
  );
}

function DeploymentDetailsModal({ job, onClose }: { job: DebeziumCdcJob | null; onClose: () => void }) {
  const deployments = job?.deployments ?? [];

  return (
    <Modal
      onOpenChange={(open) => { if (!open) onClose(); }}
      open={Boolean(job)}
      showSubmit={false}
      size="wide"
      title={`部署详情${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      {!deployments.length ? (
        <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">该部署作业还没有部署记录。</div>
      ) : (
        <div className="grid gap-3">
          {deployments.map((deployment) => (
            <div key={deployment.id ?? `${deployment.connectorId}-${deployment.remoteName}`} className="rounded-xl border border-border-subtle bg-white p-4 shadow-sm">
              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0">
                  <div className="break-words text-sm font-bold text-slate-900">{deployment.connectorName ?? '未知服务'}</div>
                  <div className="mt-1 break-all text-xs font-semibold text-slate-500">{deployment.connectUrl ?? '-'}</div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <DeploymentStatusBadge status={deployment.deploymentStatus} />
                  {deployment.remoteState ? <RemoteStateBadge state={deployment.remoteState} /> : null}
                </div>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                <InfoTile label="远端名称" value={deployment.remoteName ?? '-'} />
                <InfoTile label="部署时间" value={formatDateTime(deployment.deployedAt)} />
                <InfoTile label="更新时间" value={formatDateTime(deployment.updatedAt)} />
              </div>
              {deployment.lastError ? (
                <div className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs font-semibold leading-5 text-red-700">
                  {deployment.lastError}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function UninstallCdcJobModal({
  deployments,
  disabled,
  job,
  onClose,
  onConnectorChange,
  onSubmit,
  selectedConnectorId,
}: {
  deployments: Array<DebeziumCdcJobDeployment & { connectorId: number }>;
  disabled?: boolean;
  job: DebeziumCdcJob | null;
  onClose: () => void;
  onConnectorChange: (value: string) => void;
  onSubmit: () => void;
  selectedConnectorId: string;
}) {
  const selectedDeployment = deployments.find((deployment) => String(deployment.connectorId) === selectedConnectorId);

  return (
    <Modal
      disabled={disabled}
      onOpenChange={(open) => { if (!open) onClose(); }}
      onSubmit={onSubmit}
      open={Boolean(job)}
      submitDisabled={disabled || !selectedConnectorId}
      submitLabel="卸载"
      title={`卸载部署作业${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      <div className="grid gap-4">
        <SelectField
          label="要卸载的部署目标"
          value={selectedConnectorId}
          onValueChange={onConnectorChange}
          required
          options={deployments.map((deployment) => ({
            label: `${deployment.connectorName ?? deployment.connectUrl ?? '未知服务'} · ${deploymentStatusLabel(deployment.deploymentStatus)}`,
            value: String(deployment.connectorId),
          }))}
        />
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold leading-5 text-red-800">
          卸载会删除所选 Debezium Connect 服务上的远端 connector「{selectedDeployment?.remoteName ?? job?.jobName ?? ''}」，不会删除 RayFlow 内的部署作业。
        </div>
      </div>
    </Modal>
  );
}

function RemoteConnectorsModal({
  actionDisabled,
  connector,
  connectorRows,
  data,
  detailTab,
  error,
  failedDeploymentCount,
  filteredJobs,
  jobKeyword,
  jobRows,
  jobs,
  loading,
  onAction,
  onClose,
  onCreateJob,
  onDeleteJob,
  onDeployJob,
  onDetailTabChange,
  onEditJob,
  onJobKeywordChange,
  onJobStatusSync,
  onRefresh,
  onRestartTask,
  onSyncAllJobs,
  onUninstallJob,
  onViewDeploymentJob,
  saving,
  selectedConnectorDeployedJobCount,
}: {
  actionDisabled?: boolean;
  connector: DebeziumConnector | null;
  connectorRows: DebeziumConnector[];
  data: DebeziumRemoteConnector[];
  detailTab: 'remote' | 'jobs';
  error: unknown;
  failedDeploymentCount: number;
  filteredJobs: DebeziumCdcJob[];
  jobKeyword: string;
  jobRows: DebeziumCdcJob[];
  jobs: DebeziumCdcJob[];
  loading?: boolean;
  onAction: (action: 'pause' | 'resume' | 'restart' | 'delete', name?: string) => void;
  onClose: () => void;
  onCreateJob: () => void;
  onDeleteJob: (job: DebeziumCdcJob) => void;
  onDeployJob: (job: DebeziumCdcJob) => void;
  onDetailTabChange: (tab: 'remote' | 'jobs') => void;
  onEditJob: (job: DebeziumCdcJob) => void;
  onJobKeywordChange: (value: string) => void;
  onJobStatusSync: (job: DebeziumCdcJob) => void;
  onRefresh: () => void;
  onRestartTask: (name: string | undefined, taskId: number | undefined) => void;
  onSyncAllJobs: () => void;
  onUninstallJob: (job: DebeziumCdcJob) => void;
  onViewDeploymentJob: (job: DebeziumCdcJob) => void;
  saving: boolean;
  selectedConnectorDeployedJobCount: number;
}) {
  const runningCount = data.filter((item) => item.state === 'RUNNING').length;
  const failedCount = data.filter((item) => item.state === 'FAILED' || (item.tasks ?? []).some((task) => task.state === 'FAILED')).length;

  return (
    <Modal
      bodyClassName="p-0"
      headerClassName="items-center px-4 py-2.5 sm:px-4"
      onOpenChange={(open) => { if (!open) onClose(); }}
      open={Boolean(connector)}
      showSubmit={false}
      size="fullscreen"
      title={connector?.connectorName ?? 'Debezium Connect 任务'}
      titleExtra={(
        <Button size="sm" className="h-7" onClick={onRefresh} disabled={loading || detailTab !== 'remote'}>
          <RefreshCw className="mr-1 h-3.5 w-3.5" />
          刷新
        </Button>
      )}
    >
      <div className="grid min-h-0 h-full grid-rows-[auto_minmax(0,1fr)]">
        <div className="flex h-10 items-center justify-between gap-3 border-b border-border-subtle bg-slate-50 px-4">
          <div className="min-w-0 truncate text-xs font-bold text-slate-500" title={connector?.connectUrl}>{connector?.connectUrl ?? '-'}</div>
          <div className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 p-0.5">
            <DebeziumCompactTabButton active={detailTab === 'remote'} icon={<ListTree className="h-3.5 w-3.5" />} label={`远端任务 ${runningCount}/${data.length}`} onClick={() => onDetailTabChange('remote')} />
            <DebeziumCompactTabButton active={detailTab === 'jobs'} icon={<Rocket className="h-3.5 w-3.5" />} label={`部署作业 ${selectedConnectorDeployedJobCount}/${jobRows.length}`} onClick={() => onDetailTabChange('jobs')} />
          </div>
        </div>
        <div className="min-h-0 overflow-auto p-3">
          {detailTab === 'jobs' ? (
            <DebeziumDeploymentJobsPanel
              connector={connector}
              connectorRows={connectorRows}
              failedDeploymentCount={failedDeploymentCount}
              filteredJobs={filteredJobs}
              jobKeyword={jobKeyword}
              jobs={jobRows}
              onCreateJob={onCreateJob}
              onDeleteJob={onDeleteJob}
              onDeployJob={onDeployJob}
              onEditJob={onEditJob}
              onJobKeywordChange={onJobKeywordChange}
              onJobStatusSync={onJobStatusSync}
              onSyncAllJobs={onSyncAllJobs}
              onUninstallJob={onUninstallJob}
              onViewDeploymentJob={onViewDeploymentJob}
              saving={saving}
            />
          ) : (
            <>
              {!loading && !error ? (
                <div className="mb-3 flex flex-wrap gap-2 text-xs font-bold">
                  <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-slate-600">总数 {data.length}</span>
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700">运行 {runningCount}</span>
                  {failedCount ? <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-red-700">异常 {failedCount}</span> : null}
                </div>
              ) : null}
              {loading ? <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">正在读取 Debezium Connect 任务...</div> : null}
              {!loading && error ? <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{getErrorMessage(error, '读取 Debezium Connect 任务失败')}</div> : null}
              {!loading && !error && !data.length ? <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">该 Debezium Connect 当前没有 connector 任务。</div> : null}
              {!loading && !error && data.length ? (
                <div className="grid gap-2">
                  {data.map((item) => {
                    const associatedJob = findAssociatedJob(connector?.id, item.name, jobs);
                    return (
                      <RemoteConnectorCard
                        key={item.name ?? item.connectorClass}
                        actionDisabled={actionDisabled}
                        associatedJob={associatedJob}
                        item={item}
                        onAction={onAction}
                        onRestartTask={onRestartTask}
                      />
                    );
                  })}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

function RemoteConnectorCard({
  actionDisabled,
  associatedJob,
  item,
  onAction,
  onRestartTask,
}: {
  actionDisabled?: boolean;
  associatedJob?: DebeziumCdcJob;
  item: DebeziumRemoteConnector;
  onAction: (action: 'pause' | 'resume' | 'restart' | 'delete', name?: string) => void;
  onRestartTask: (name: string | undefined, taskId: number | undefined) => void;
}) {
  return (
    <div className="rounded-lg border border-border-subtle bg-white p-3 shadow-sm">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-slate-900" title={item.name}>{item.name ?? '-'}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <RemoteStateBadge state={item.state} />
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">{remoteConnectorTypeLabel(item.type)}</span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">{connectorClassDisplayName(item.connectorClass)}</span>
          </div>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {item.state === 'PAUSED' ? (
            <ResourceActionButton disabled={actionDisabled || !item.name} label="恢复" onClick={() => onAction('resume', item.name)}><Play className="h-3.5 w-3.5" /></ResourceActionButton>
          ) : (
            <ResourceActionButton disabled={actionDisabled || !item.name} label="暂停" onClick={() => onAction('pause', item.name)}><Pause className="h-3.5 w-3.5" /></ResourceActionButton>
          )}
          <ResourceActionButton disabled={actionDisabled || !item.name} label="重启" onClick={() => onAction('restart', item.name)}><RotateCcw className="h-3.5 w-3.5" /></ResourceActionButton>
          <ResourceActionButton disabled={actionDisabled || !item.name} tone="danger" label="卸载" onClick={() => onAction('delete', item.name)}><Trash2 className="h-3.5 w-3.5" /></ResourceActionButton>
        </div>
      </div>
      <div className="mt-2 grid gap-2 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">关联作业</div>
          <div className="mt-1">
            <AssociatedJobBadge job={associatedJob} />
          </div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Worker</div>
          <div className="mt-1 break-all font-mono text-xs font-semibold text-slate-600">{item.workerId ?? '-'}</div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Tasks</div>
          <div className="mt-1">
            <TaskSummary connectorName={item.name} disabled={actionDisabled} onRestartTask={onRestartTask} tasks={item.tasks ?? []} />
          </div>
        </div>
      </div>
    </div>
  );
}

function TaskSummary({
  connectorName,
  disabled,
  onRestartTask,
  tasks,
}: {
  connectorName?: string;
  disabled?: boolean;
  onRestartTask: (name: string | undefined, taskId: number | undefined) => void;
  tasks: DebeziumRemoteConnectorTask[];
}) {
  if (!tasks.length) {
    return <span className="text-xs font-semibold text-slate-400">无 task 明细</span>;
  }
  const running = tasks.filter((task) => task.state === 'RUNNING').length;
  const failedTasks = tasks.filter((task) => task.state === 'FAILED' || task.trace);
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">{running}/{tasks.length} 运行中</span>
        {failedTasks.length ? <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">{failedTasks.length} 失败</span> : null}
      </div>
      {failedTasks.length ? failedTasks.map((task) => (
        <details key={task.id ?? `${task.workerId}-${task.state}`} className="rounded border border-red-100 bg-red-50 px-2 py-1 text-xs text-red-700">
          <summary className="cursor-pointer font-bold">task {task.id ?? '-'} 异常详情</summary>
          <button
            type="button"
            disabled={disabled || task.id === undefined}
            onClick={() => onRestartTask(connectorName, task.id)}
            className="mt-2 rounded border border-red-200 bg-white px-2 py-1 text-xs font-bold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            重启 task
          </button>
          <div className="mt-1 break-all text-red-500">{task.workerId ?? '-'}</div>
          {task.trace ? <div className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap">{task.trace}</div> : null}
        </details>
      )) : null}
    </div>
  );
}

function RemoteStateBadge({ state }: { state?: string }) {
  const normalized = (state ?? '').toUpperCase();
  const className = normalized === 'RUNNING'
    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
    : normalized === 'FAILED'
      ? 'border-red-200 bg-red-50 text-red-700'
      : 'border-slate-200 bg-slate-50 text-slate-600';
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${className}`}>{remoteStateLabel(state)}</span>;
}

function remoteStateLabel(state?: string) {
  switch ((state ?? '').toUpperCase()) {
    case 'RUNNING':
      return '运行中';
    case 'FAILED':
      return '失败';
    case 'PAUSED':
      return '已暂停';
    case 'UNASSIGNED':
      return '未分配';
    case 'DESTROYED':
      return '已销毁';
    case 'RESTARTING':
      return '重启中';
    default:
      return state || '-';
  }
}

function remoteConnectorTypeLabel(type?: string) {
  switch ((type ?? '').toLowerCase()) {
    case 'source':
      return '源端';
    case 'sink':
      return '目标端';
    default:
      return type || '-';
  }
}

function deploymentStatusLabel(status?: string) {
  switch ((status ?? '').toUpperCase()) {
    case 'DEPLOYED':
      return '已部署';
    case 'FAILED':
      return '部署失败';
    case 'UNINSTALLED':
      return '已卸载';
    case 'DRAFT':
      return '未部署';
    default:
      return status || '未知';
  }
}

function remoteActionLabel(action: 'pause' | 'resume' | 'restart' | 'delete') {
  switch (action) {
    case 'pause':
      return '暂停';
    case 'resume':
      return '恢复';
    case 'restart':
      return '重启';
    case 'delete':
      return '卸载';
    default:
      return '操作';
  }
}

function connectorClassDisplayName(connectorClass?: string) {
  const option = debeziumConnectorTypeOptions.find((item) => item.connectorClass && item.connectorClass === connectorClass);
  if (option) {
    return option.label;
  }
  if (!connectorClass) {
    return '-';
  }
  const normalized = connectorClass.toLowerCase();
  if (normalized.includes('mysql')) return 'MySQL';
  if (normalized.includes('sqlserver')) return 'SQL Server';
  if (normalized.includes('postgres')) return 'PostgreSQL';
  if (normalized.includes('oracle')) return 'Oracle';
  if (normalized.includes('mongodb') || normalized.includes('mongo')) return 'MongoDB';
  return '自定义';
}
