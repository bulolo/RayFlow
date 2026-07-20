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
  const [jobPage, setJobPage] = useState(1);
  const [jobPageSize, setJobPageSize] = useState(10);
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
  const [activeSection, setActiveSection] = useState<'jobs' | 'connectors'>('jobs');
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
  const activeConnectorCount = connectorRows.filter((row) => row.status === 'ACTIVE').length;
  const unreachableConnectorCount = connectorRows.filter((row) => row.status === 'UNREACHABLE').length;
  const activeJobCount = jobRows.filter((row) => row.status !== 'INACTIVE').length;
  const deployedJobCount = jobRows.filter((row) => activeDeployments(row).length > 0).length;
  const activeDeploymentCount = jobRows.reduce((total, row) => total + activeDeployments(row).length, 0);
  const failedDeploymentCount = jobRows.reduce((total, row) => total + (row.deployments ?? []).filter((deployment) => (deployment.deploymentStatus ?? '').toUpperCase() === 'FAILED').length, 0);
  const undeployedJobCount = jobRows.filter((row) => !row.deployments?.length || (row.deployments ?? []).every((deployment) => (deployment.deploymentStatus ?? '').toUpperCase() === 'UNINSTALLED')).length;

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
  const jobPageCount = Math.max(1, Math.ceil(filteredJobs.length / jobPageSize));
  const currentConnectorPage = Math.min(connectorPage, connectorPageCount);
  const currentJobPage = Math.min(jobPage, jobPageCount);
  const paginatedConnectors = useMemo(
    () => filteredConnectors.slice((currentConnectorPage - 1) * connectorPageSize, currentConnectorPage * connectorPageSize),
    [connectorPageSize, currentConnectorPage, filteredConnectors],
  );
  const paginatedJobs = useMemo(
    () => filteredJobs.slice((currentJobPage - 1) * jobPageSize, currentJobPage * jobPageSize),
    [currentJobPage, filteredJobs, jobPageSize],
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
      toast.success(`Debezium 连接器服务「${connectorForm.connectorName}」已添加`);
      setConnectorCreateOpen(false);
      await refetchAll();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Debezium 连接器服务失败'));
    }
  }

  async function handleUpdateConnector() {
    if (!editingConnector?.id) return;
    try {
      await updateConnector.mutateAsync({ id: editingConnector.id, data: normalizeDebeziumConnectorForm(connectorForm) });
      toast.success(`Debezium 连接器服务「${connectorForm.connectorName}」已更新`);
      setEditingConnector(null);
      await refetchAll();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Debezium 连接器服务失败'));
    }
  }

  async function handleDeleteConnector() {
    if (!pendingDeleteConnector?.id) return;
    try {
      await deleteConnector.mutateAsync(pendingDeleteConnector.id);
      toast.success(`Debezium 连接器服务「${pendingDeleteConnector.connectorName}」已删除`);
      setPendingDeleteConnector(null);
      await refetchAll();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Debezium 连接器服务失败'));
    }
  }

  async function handleCheckConnector(connector: DebeziumConnector) {
    if (!connector.id) return;
    try {
      const ok = await checkConnector.mutateAsync(connector.id);
      await connectors.refetch();
      if (ok) {
        toast.success(`Debezium 连接器服务「${connector.connectorName}」连通正常`);
        return;
      }
      toast.error(`Debezium 连接器服务「${connector.connectorName}」不可用`);
    } catch (error) {
      await connectors.refetch();
      toast.error(getErrorMessage(error, '检测 Debezium 连接器服务失败'));
    }
  }

  async function handleCreateJob() {
    try {
      await createJob.mutateAsync(normalizeDebeziumCdcJobForm(jobForm));
      toast.success(`CDC 作业「${jobForm.jobName}」已添加`);
      setJobCreateOpen(false);
      await jobs.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 CDC 作业失败'));
    }
  }

  async function handleUpdateJob() {
    if (!editingJob?.id) return;
    try {
      await updateJob.mutateAsync({ id: editingJob.id, data: normalizeDebeziumCdcJobForm(jobForm) });
      toast.success(`CDC 作业「${jobForm.jobName}」已更新`);
      setEditingJob(null);
      await jobs.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 CDC 作业失败'));
    }
  }

  async function handleDeleteJob() {
    if (!pendingDeleteJob?.id) return;
    try {
      await deleteJob.mutateAsync(pendingDeleteJob.id);
      toast.success(`CDC 作业「${pendingDeleteJob.jobName}」已删除`);
      setPendingDeleteJob(null);
      await jobs.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 CDC 作业失败'));
    }
  }

  function openDeployJob(job: DebeziumCdcJob) {
    const availableConnectors = deployableConnectors(job, connectorRows);
    if (!availableConnectors.length) {
      toast.error(`CDC 作业「${job.jobName ?? ''}」已部署到全部连接器服务，请先卸载目标服务后再重新部署`);
      return;
    }
    setPendingDeployJob(job);
    setDeployConnectorId(String(availableConnectors[0]?.id ?? ''));
  }

  function openUninstallJob(job: DebeziumCdcJob) {
    const deployments = uninstallableDeployments(job);
    setPendingUninstallJob(job);
    setUninstallConnectorId(String(deployments[0]?.connectorId ?? ''));
  }

  async function handleDeployJob() {
    const jobId = pendingDeployJob?.id;
    const connectorId = Number(deployConnectorId);
    if (!jobId || !connectorId) return;
    const connector = deployableConnectors(pendingDeployJob, connectorRows).find((row) => row.id === connectorId);
    if (!connector) {
      toast.error('该 CDC 作业已部署到所选连接器服务，请先卸载后再重新部署');
      return;
    }
    try {
      const ok = await deployJob.mutateAsync({ jobId, connectorId });
      await jobs.refetch();
      if (ok) {
        toast.success(`CDC 作业「${pendingDeployJob?.jobName ?? ''}」已部署到 ${connector?.connectorName ?? 'Kafka Connect'}`);
        setPendingDeployJob(null);
        return;
      }
      toast.error(`CDC 作业「${pendingDeployJob?.jobName ?? ''}」部署失败`);
    } catch (error) {
      await jobs.refetch();
      toast.error(getErrorMessage(error, '部署 CDC 作业失败'));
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
        toast.success(`CDC 作业「${pendingUninstallJob?.jobName ?? ''}」已从 ${deployment?.connectorName ?? deployment?.connectUrl ?? 'Debezium Connect'} 卸载`);
        setPendingUninstallJob(null);
        return;
      }
      toast.error(`CDC 作业「${pendingUninstallJob?.jobName ?? ''}」卸载失败`);
    } catch (error) {
      await jobs.refetch();
      toast.error(getErrorMessage(error, '卸载 CDC 作业部署失败'));
    }
  }

  async function handleSyncJobDeploymentStatus(job: DebeziumCdcJob) {
    if (!job.id) return;
    try {
      await syncJobStatus.mutateAsync(job.id);
      await jobs.refetch();
      toast.success(`CDC 作业「${job.jobName}」部署状态已同步`);
    } catch (error) {
      toast.error(getErrorMessage(error, '同步 CDC 作业部署状态失败'));
    }
  }

  async function handleSyncAllJobDeploymentStatus() {
    try {
      await syncAllJobStatus.mutateAsync();
      await jobs.refetch();
      toast.success('全部 CDC 作业部署状态已同步');
    } catch (error) {
      toast.error(getErrorMessage(error, '一键同步 CDC 作业部署状态失败'));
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
    <div className="grid gap-5">
      <div className="overflow-hidden border border-border-subtle bg-white">
        <div className="border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-5 py-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Cable className="h-5 w-5 text-primary" />
                <h3 className="text-lg font-bold text-foreground">Debezium CDC</h3>
              </div>
              <p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-muted-foreground">
                维护 CDC 作业配置，部署时选择目标 Kafka Connect / Debezium Connect；连接器服务可查看并管理已部署任务。
              </p>
            </div>
          </div>
          <div className="mt-5 grid gap-3 md:grid-cols-4">
            <SummaryCard label="作业模板" value={jobRows.length} hint={`${activeJobCount} 个启用`} />
            <SummaryCard label="部署情况" value={activeDeploymentCount} hint={`${deployedJobCount} 个模板已部署 · ${failedDeploymentCount} 个失败 · ${undeployedJobCount} 个未部署`} tone={failedDeploymentCount ? 'danger' : 'default'} />
            <SummaryCard label="连接器服务" value={connectorRows.length} hint={`${activeConnectorCount} 个可用`} />
            <SummaryCard label="异常服务" value={unreachableConnectorCount} hint="需要检查网络或地址" tone={unreachableConnectorCount ? 'danger' : 'default'} />
          </div>
        </div>

        <div className="border-b border-border-subtle px-5 py-3">
          <div className="flex flex-wrap gap-2">
            <SectionTabButton
              active={activeSection === 'jobs'}
              count={jobRows.length}
              description="可复用配置模板"
              icon={<Rocket className="h-4 w-4" />}
              label="CDC 作业模板"
              onClick={() => setActiveSection('jobs')}
            />
            <SectionTabButton
              active={activeSection === 'connectors'}
              count={connectorRows.length}
              description="Kafka Connect 环境"
              icon={<Cable className="h-4 w-4" />}
              label="连接器服务"
              onClick={() => setActiveSection('connectors')}
            />
          </div>
        </div>

        {activeSection === 'jobs' ? (
          <div className="min-w-0">
            <div className="flex flex-col gap-3 border-b border-border-subtle p-4 md:flex-row md:items-center md:justify-between">
              <SearchInput
                onChange={(value) => {
                  setJobKeyword(value);
                  setJobPage(1);
                }}
                placeholder="搜索作业名称、描述或连接器类型"
                value={jobKeyword}
              />
              <div className="flex flex-wrap items-center gap-2">
                {!connectorRows.length ? <div className="text-xs font-semibold text-amber-700">还没有连接器服务，作业可维护但暂不能部署。</div> : null}
                <Button size="sm" variant="primary" onClick={openCreateJob}>添加 CDC 作业</Button>
                <Button size="sm" disabled={saving || !connectorRows.length || !jobRows.length} onClick={() => void handleSyncAllJobDeploymentStatus()}>
                  <RefreshCw className="mr-1 h-3.5 w-3.5" />
                  一键同步状态
                </Button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-[1240px]">
                <div className="grid grid-cols-[minmax(20rem,1.4fr)_9rem_minmax(18rem,1.1fr)_6rem_10rem_20rem] gap-4 bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
                  <span>作业名称</span>
                  <span>连接器类型</span>
                  <span>部署状态</span>
                  <span className="text-right">模板状态</span>
                  <span>更新时间</span>
                  <span className="text-right">操作</span>
                </div>
                {paginatedJobs.length ? (
                  paginatedJobs.map((row) => {
                    const hasUninstallableDeployment = uninstallableDeployments(row).length > 0;
                    const hasDeployableConnector = deployableConnectors(row, connectorRows).length > 0;
                    return (
                    <div key={row.id} className="grid grid-cols-[minmax(20rem,1.4fr)_9rem_minmax(18rem,1.1fr)_6rem_10rem_20rem] items-start gap-4 border-t border-border-subtle px-4 py-3 text-sm">
                      <div className="min-w-0">
                        <div className="break-words font-bold text-slate-900">{row.jobName}</div>
                        {row.description ? <div className="mt-1 break-words text-xs font-medium text-slate-400">{row.description}</div> : null}
                      </div>
                      <span className="min-w-0 break-words text-sm font-semibold text-slate-600">{connectorClassDisplayName(row.connectorClass)}</span>
                      <DeploymentSummary deployments={row.deployments ?? []} />
                      <span className="text-right"><TemplateStatusBadge status={row.status} /></span>
                      <span className="min-w-0 break-words text-xs font-medium text-slate-500">{formatDateTime(row.updatedAt)}</span>
                      <span className="flex justify-end gap-2">
                        <ResourceActionButton disabled={saving || row.status === 'INACTIVE' || !hasDeployableConnector} label={hasDeployableConnector ? '部署' : '已部署到全部服务'} onClick={() => openDeployJob(row)}><Rocket className="h-3.5 w-3.5" /></ResourceActionButton>
                        <ResourceActionButton disabled={saving || !hasUninstallableDeployment} label="卸载部署" onClick={() => openUninstallJob(row)}><Unplug className="h-3.5 w-3.5" /></ResourceActionButton>
                        <ResourceActionButton disabled={saving || !connectorRows.length} label="同步状态" onClick={() => void handleSyncJobDeploymentStatus(row)}><RefreshCw className="h-3.5 w-3.5" /></ResourceActionButton>
                        <ResourceActionButton disabled={!row.deployments?.length} label="部署详情" onClick={() => setViewingDeploymentJob(row)}><ListTree className="h-3.5 w-3.5" /></ResourceActionButton>
                        <ResourceActionButton label="编辑" onClick={() => openEditJob(row)}><Pencil className="h-3.5 w-3.5" /></ResourceActionButton>
                        <ResourceActionButton tone="danger" label="删除" onClick={() => setPendingDeleteJob(row)}><Trash2 className="h-3.5 w-3.5" /></ResourceActionButton>
                      </span>
                    </div>
                    );
                  })
                ) : (
                  <EmptyRow message={jobRows.length === 0 ? '暂无 CDC 作业模板，请先添加配置。' : '没有匹配的 CDC 作业'} />
                )}
              </div>
            </div>
            <TablePagination
              disabled={jobs.isFetching || saving}
              end={Math.min(currentJobPage * jobPageSize, filteredJobs.length)}
              onPageChange={setJobPage}
              onPageSizeChange={(size) => {
                setJobPage(1);
                setJobPageSize(size);
              }}
              page={currentJobPage}
              pageCount={jobPageCount}
              pageSize={jobPageSize}
              start={filteredJobs.length === 0 ? 0 : (currentJobPage - 1) * jobPageSize + 1}
              total={filteredJobs.length}
            />
          </div>
        ) : (
          <div className="min-w-0">
            <div className="flex flex-col gap-3 border-b border-border-subtle p-4 md:flex-row md:items-center md:justify-between">
              <SearchInput
                onChange={(value) => {
                  setConnectorKeyword(value);
                  setConnectorPage(1);
                }}
                placeholder="搜索连接器服务名称、地址或描述"
                value={connectorKeyword}
              />
              <Button size="sm" variant="primary" onClick={openCreateConnector}>添加连接器服务</Button>
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.45fr)_minmax(0,0.7fr)_13rem] gap-3 bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
              <span>名称</span>
              <span>Kafka Connect 地址</span>
              <span className="text-right">状态</span>
              <span>更新时间</span>
              <span className="text-right">操作</span>
            </div>
            {paginatedConnectors.length ? (
              paginatedConnectors.map((row) => (
                <div key={row.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.45fr)_minmax(0,0.7fr)_13rem] items-start gap-3 border-t border-border-subtle px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <div className="break-words font-bold text-slate-900">{row.connectorName}</div>
                    {row.description ? <div className="mt-1 break-words text-xs font-medium text-slate-400">{row.description}</div> : null}
                  </div>
                  <span className="min-w-0 break-all text-slate-600">{row.connectUrl}</span>
                  <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.status)} /></span>
                  <span className="min-w-0 break-words text-xs font-medium text-slate-500">{formatDateTime(row.updatedAt)}</span>
                  <span className="flex justify-end gap-2">
                    <ResourceActionButton disabled={!row.id} label="查看任务" onClick={() => setViewingRemoteConnector(row)}><ListTree className="h-3.5 w-3.5" /></ResourceActionButton>
                    <ResourceActionButton disabled={saving} label="检测服务" onClick={() => void handleCheckConnector(row)}><Activity className="h-3.5 w-3.5" /></ResourceActionButton>
                    <ResourceActionButton label="编辑" onClick={() => openEditConnector(row)}><Pencil className="h-3.5 w-3.5" /></ResourceActionButton>
                    <ResourceActionButton tone="danger" label="删除" onClick={() => setPendingDeleteConnector(row)}><Trash2 className="h-3.5 w-3.5" /></ResourceActionButton>
                  </span>
                </div>
              ))
            ) : (
              <EmptyRow message={connectorRows.length === 0 ? '暂无 Debezium 连接器服务，请先添加 Kafka Connect 地址。' : '没有匹配的连接器服务'} />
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
        )}
      </div>

      <DebeziumConnectorFormModal disabled={saving} form={connectorForm} onFormChange={setConnectorForm} onOpenChange={setConnectorCreateOpen} onSubmit={handleCreateConnector} open={connectorCreateOpen} submitLabel="添加" title="添加 Debezium 连接器服务" />
      <DebeziumConnectorFormModal disabled={saving} form={connectorForm} onFormChange={setConnectorForm} onOpenChange={(open) => { if (!open) setEditingConnector(null); }} onSubmit={handleUpdateConnector} open={Boolean(editingConnector)} submitLabel="保存" title={`编辑 ${editingConnector?.connectorName ?? ''}`} />
      <DebeziumCdcJobFormModal disabled={saving} form={jobForm} onFormChange={setJobForm} onOpenChange={setJobCreateOpen} onSubmit={handleCreateJob} open={jobCreateOpen} submitLabel="添加" title="添加 CDC 作业" />
      <DebeziumCdcJobFormModal disabled={saving} form={jobForm} onFormChange={setJobForm} onOpenChange={(open) => { if (!open) setEditingJob(null); }} onSubmit={handleUpdateJob} open={Boolean(editingJob)} submitLabel="保存" title={`编辑 ${editingJob?.jobName ?? ''}`} />
      <RemoteConnectorsModal
        actionDisabled={saving}
        connector={viewingRemoteConnector}
        data={remoteConnectors.data ?? []}
        error={remoteConnectors.error}
        jobs={jobRows}
        loading={remoteConnectors.isLoading || remoteConnectors.isFetching}
        onAction={(action, name) => {
          if (action === 'delete') {
            setPendingRemoteDeleteName(name ?? null);
            return;
          }
          void handleRemoteConnectorAction(action, name);
        }}
        onClose={() => setViewingRemoteConnector(null)}
        onRefresh={() => void remoteConnectors.refetch()}
        onRestartTask={(name, taskId) => void handleRestartRemoteTask(name, taskId)}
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
      <ConfirmModal confirmLabel="删除" description={`删除后将移除 Debezium 连接器服务「${pendingDeleteConnector?.connectorName ?? ''}」。`} onClose={() => setPendingDeleteConnector(null)} onConfirm={handleDeleteConnector} open={Boolean(pendingDeleteConnector)} title="删除 Debezium 连接器服务" tone="danger" />
      <ConfirmModal confirmLabel="删除" description={`删除后将移除 CDC 作业「${pendingDeleteJob?.jobName ?? ''}」。`} onClose={() => setPendingDeleteJob(null)} onConfirm={handleDeleteJob} open={Boolean(pendingDeleteJob)} title="删除 CDC 作业" tone="danger" />
      <ConfirmModal
        confirmLabel="卸载"
        description={`将从 ${viewingRemoteConnector?.connectorName ?? '当前连接器服务'} 卸载远端任务「${pendingRemoteDeleteName ?? ''}」。RayFlow 内的 CDC 作业模板不会删除。`}
        onClose={() => setPendingRemoteDeleteName(null)}
        onConfirm={handleConfirmRemoteConnectorDelete}
        open={Boolean(pendingRemoteDeleteName)}
        title="卸载 Debezium Connect 任务"
        tone="danger"
      />
    </div>
  );
}

function SummaryCard({ hint, label, tone = 'default', value }: { hint: string; label: string; tone?: 'default' | 'danger'; value: number | string }) {
  const valueClassName = tone === 'danger' ? 'text-red-600' : 'text-slate-900';
  return (
    <div className="rounded-xl border border-border-subtle bg-white px-4 py-3 shadow-sm">
      <div className="text-xs font-bold text-muted-foreground">{label}</div>
      <div className={`mt-1 text-2xl font-black ${valueClassName}`}>{value}</div>
      <div className="mt-1 text-xs font-semibold text-slate-400">{hint}</div>
    </div>
  );
}

function SectionTabButton({
  active,
  count,
  description,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  count: number;
  description: string;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex min-w-56 items-center justify-between gap-4 rounded-xl border px-4 py-3 text-left transition ${
        active
          ? 'border-primary bg-primary/5 text-primary shadow-sm'
          : 'border-border-subtle bg-white text-slate-600 hover:border-primary/40 hover:bg-slate-50'
      }`}
    >
      <span className="flex min-w-0 items-center gap-3">
        <span className={`rounded-lg p-2 ${active ? 'bg-primary/10' : 'bg-slate-100'}`}>{icon}</span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-bold">{label}</span>
          <span className="mt-0.5 block truncate text-xs font-semibold text-muted-foreground">{description}</span>
        </span>
      </span>
      <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${active ? 'bg-primary text-white' : 'bg-slate-100 text-slate-500'}`}>{count}</span>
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
        className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
      />
    </div>
  );
}

function EmptyRow({ message }: { message: string }) {
  return <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">{message}</div>;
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
          <div className="flex flex-wrap items-center gap-1">
            <DeploymentStatusBadge status={deployment.deploymentStatus} />
            {deployment.remoteState ? <RemoteStateBadge state={deployment.remoteState} /> : null}
          </div>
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

function TemplateStatusBadge({ status }: { status?: string }) {
  const active = (status ?? '').toUpperCase() !== 'INACTIVE';
  const className = active ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-600';
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${className}`}>{active ? '启用' : '停用'}</span>;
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
        <Field label="作业名称" value={form.jobName} onChange={(event) => onFormChange({ ...form, jobName: event.target.value })} placeholder="mysql-inventory" required error={open && !form.jobName.trim() ? '请输入 CDC 作业名称' : undefined} />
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
          label="模板状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="MySQL inventory CDC 作业" />
        <div className="md:col-span-2">
          <Textarea
            className="min-h-72 font-mono text-xs"
            error={configError || (open && !form.config.trim() ? '请输入 CDC 作业配置 JSON' : undefined)}
            hint="后端会自动写入作业名称和连接器类型。这里填写 Kafka Connect 配置 JSON 对象。"
            label="CDC 作业配置 JSON"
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
      title={`部署 CDC 作业${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      <div className="grid gap-4">
        <SelectField
          label="目标 Debezium 连接器服务"
          value={selectedConnectorId}
          onValueChange={onConnectorChange}
          required
          options={connectors.filter((connector): connector is DebeziumConnector & { id: number } => Boolean(connector.id)).map((connector) => ({
            label: `${connector.connectorName} · ${connector.connectUrl}`,
            value: String(connector.id),
          }))}
        />
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold leading-5 text-amber-800">
          部署后会在所选服务上创建同名 connector；该作业当前已部署的连接器服务不会出现在这里。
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
        <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">该 CDC 作业还没有部署记录。</div>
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
      title={`卸载 CDC 作业部署${job?.jobName ? `：${job.jobName}` : ''}`}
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
          卸载会删除所选 Debezium Connect 服务上的远端 connector「{selectedDeployment?.remoteName ?? job?.jobName ?? ''}」，不会删除 RayFlow 内的 CDC 作业模板。
        </div>
      </div>
    </Modal>
  );
}

function RemoteConnectorsModal({
  actionDisabled,
  connector,
  data,
  error,
  jobs,
  loading,
  onAction,
  onClose,
  onRefresh,
  onRestartTask,
}: {
  actionDisabled?: boolean;
  connector: DebeziumConnector | null;
  data: DebeziumRemoteConnector[];
  error: unknown;
  jobs: DebeziumCdcJob[];
  loading?: boolean;
  onAction: (action: 'pause' | 'resume' | 'restart' | 'delete', name?: string) => void;
  onClose: () => void;
  onRefresh: () => void;
  onRestartTask: (name: string | undefined, taskId: number | undefined) => void;
}) {
  const runningCount = data.filter((item) => item.state === 'RUNNING').length;
  const failedCount = data.filter((item) => item.state === 'FAILED' || (item.tasks ?? []).some((task) => task.state === 'FAILED')).length;

  return (
    <Modal
      onOpenChange={(open) => { if (!open) onClose(); }}
      open={Boolean(connector)}
      showSubmit={false}
      size="wide"
      title={`Debezium Connect 任务${connector?.connectorName ? `：${connector.connectorName}` : ''}`}
      titleExtra={(
        <Button size="sm" onClick={onRefresh} disabled={loading}>
          <RefreshCw className="mr-1 h-3.5 w-3.5" />
          刷新
        </Button>
      )}
    >
      <div className="grid gap-3">
        <div className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-slate-50 px-4 py-3 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            {connector?.connectUrl ? <div className="break-all text-xs font-semibold text-muted-foreground">{connector.connectUrl}</div> : null}
          </div>
          {!loading && !error ? (
            <div className="flex shrink-0 flex-wrap gap-2 text-xs font-bold">
              <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-slate-600">总数 {data.length}</span>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-700">运行 {runningCount}</span>
              {failedCount ? <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-red-700">异常 {failedCount}</span> : null}
            </div>
          ) : null}
        </div>
        {loading ? <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">正在读取 Debezium Connect 任务...</div> : null}
        {!loading && error ? <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{getErrorMessage(error, '读取 Debezium Connect 任务失败')}</div> : null}
        {!loading && !error && !data.length ? <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">该 Debezium Connect 当前没有 connector 任务。</div> : null}
        {!loading && !error && data.length ? (
          <div className="grid gap-3">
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
    <div className="rounded-xl border border-border-subtle bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="break-words text-sm font-bold text-slate-900">{item.name ?? '-'}</div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <RemoteStateBadge state={item.state} />
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">{remoteConnectorTypeLabel(item.type)}</span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">{connectorClassDisplayName(item.connectorClass)}</span>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          {item.state === 'PAUSED' ? (
            <ResourceActionButton disabled={actionDisabled || !item.name} label="恢复" onClick={() => onAction('resume', item.name)}><Play className="h-3.5 w-3.5" /></ResourceActionButton>
          ) : (
            <ResourceActionButton disabled={actionDisabled || !item.name} label="暂停" onClick={() => onAction('pause', item.name)}><Pause className="h-3.5 w-3.5" /></ResourceActionButton>
          )}
          <ResourceActionButton disabled={actionDisabled || !item.name} label="重启" onClick={() => onAction('restart', item.name)}><RotateCcw className="h-3.5 w-3.5" /></ResourceActionButton>
          <ResourceActionButton disabled={actionDisabled || !item.name} tone="danger" label="卸载" onClick={() => onAction('delete', item.name)}><Trash2 className="h-3.5 w-3.5" /></ResourceActionButton>
        </div>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">关联模板</div>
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
