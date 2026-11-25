'use client';

import { DebeziumDeploymentJobsPanel } from '@/features/resource-center/components/debezium-deployment-details';
import { exportDebeziumJob, importDebeziumJob } from '@/features/resource-center/lib/deployment-job-transfer';

import { Tooltip } from '@/components/ui';
import { collectAllPages } from '@/shared/api/pagination';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { useGetDebeziumCdcJob } from '@/shared/api';
import { Activity, Cable, ListTree, Pencil, Trash2 } from 'lucide-react';
import { Button, ConfirmModal } from '@/components/ui';
import { TablePagination } from '@/components/data-display/table-shell';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import {
  checkDebeziumConnector,
  checkAllDebeziumJobSourceTableCdc,
  checkDebeziumJobSourceTableCdc,
  createDebeziumConnector,
  createDebeziumJob,
  type DebeziumJobListParams,
  debeziumConnectorQueryKey,
  debeziumJobQueryKey,
  deleteDebeziumConnector,
  deleteDebeziumJob,
  deployDebeziumJob,
  listDebeziumConnectors,
  listDebeziumJobs,
  listDebeziumRemoteConnectors,
  operateDebeziumRemoteConnector,
  restartDebeziumRemoteConnectorTask,
  resetDebeziumJobDeployment,
  syncAllDebeziumJobDeploymentStatus,
  syncDebeziumJobDeploymentStatus,
  uninstallDebeziumJobDeployment,
  updateDebeziumConnector,
  updateDebeziumJob,
} from '@/features/resource-center/api/debezium-connectors';
import {
  deployableConnectors,
  uninstallableDeployments,
} from '@/features/resource-center/lib/debezium-connectors';
import {
  type DebeziumCdcJobFormState,
  type DebeziumConnectorFormState,
  connectionStatusLabel,
  emptyDebeziumCdcJobForm,
  emptyDebeziumConnectorForm,
  formatJsonObject,
  normalizeDebeziumCdcJobForm,
  normalizeDebeziumConnectorForm,
} from '@/features/resource-center/lib/resource-center-forms';
import { formatDateTime } from '@/shared/domain/resource-format';
import type {
  DebeziumCdcJob,
  DebeziumConnector,
  DebeziumRemoteConnectorAction,
} from '@/features/resource-center/types/debezium-connectors';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from '@/lib/toast';
import {
  DebeziumCdcJobFormModal,
  DebeziumConnectorFormModal,
  DeployCdcJobModal,
  DeploymentDetailsModal,
  EmptyRow,
  RemoteConnectorsModal,
  SearchInput,
  SourceCdcDetailsModal,
  UninstallCdcJobModal,
  type DebeziumDeploymentStatusFilter,
  type DebeziumJobSortField,
  type DebeziumJobStatusFilter,
  remoteActionLabel,
} from '@/features/resource-center/components/debezium-connectors-content';
import type { SortOrder } from '@/components/data-display/table-column-controls';

export function DebeziumConnectorsPanel() {
  const searchParams = useSearchParams();
  const requestedJobId = Number(searchParams.get('jobId') ?? 0);
  const requestedJobQuery = useGetDebeziumCdcJob(requestedJobId, {
    query: { enabled: Number.isSafeInteger(requestedJobId) && requestedJobId > 0 },
  });
  const [connectorKeyword, setConnectorKeyword] = useState('');
  const [connectorPage, setConnectorPage] = useState(1);
  const [connectorPageSize, setConnectorPageSize] = useState(10);
  const [connectorOptionKeyword, setConnectorOptionKeyword] = useState('');
  const connectorListParams = useMemo(() => ({
    isPager: 1,
    page: connectorPage,
    size: connectorPageSize,
    keyword: connectorKeyword.trim() || undefined,
  }), [connectorKeyword, connectorPage, connectorPageSize]);
  const connectors = useQuery({
    queryKey: debeziumConnectorQueryKey(connectorListParams),
    queryFn: ({ signal }) => listDebeziumConnectors(connectorListParams, { signal }),
    placeholderData: keepPreviousData,
  });
  const connectorOptionsQuery = useQuery({
    queryKey: [...debeziumConnectorQueryKey({}), 'options'],
    queryFn: ({ signal }) => collectAllPages(
      (page, size) => listDebeziumConnectors({ isPager: 1, page, size }, { signal }),
      (connector) => connector.id,
    ),
  });
  const createConnector = useMutation({ mutationFn: createDebeziumConnector });
  const updateConnector = useMutation({ mutationFn: updateDebeziumConnector });
  const deleteConnector = useMutation({ mutationFn: deleteDebeziumConnector });
  const checkConnector = useMutation({ mutationFn: checkDebeziumConnector });
  const createJob = useMutation({ mutationFn: createDebeziumJob });
  const updateJob = useMutation({ mutationFn: updateDebeziumJob });
  const deleteJob = useMutation({ mutationFn: deleteDebeziumJob });
  const deployJob = useMutation({ mutationFn: deployDebeziumJob });
  const resetJobDeployment = useMutation({ mutationFn: resetDebeziumJobDeployment });
  const uninstallJob = useMutation({ mutationFn: uninstallDebeziumJobDeployment });
  const syncJobStatus = useMutation({ mutationFn: syncDebeziumJobDeploymentStatus });
  const syncAllJobStatus = useMutation({ mutationFn: syncAllDebeziumJobDeploymentStatus });
  const checkJobSourceCdc = useMutation({ mutationFn: checkDebeziumJobSourceTableCdc });
  const checkAllJobSourceCdc = useMutation({ mutationFn: checkAllDebeziumJobSourceTableCdc });
  const remoteConnectorAction = useMutation({ mutationFn: operateDebeziumRemoteConnector });
  const remoteTaskRestart = useMutation({ mutationFn: restartDebeziumRemoteConnectorTask });
  const connectorRows = useMemo(() => connectors.data?.list ?? [], [connectors.data?.list]);
  const connectorOptions = useMemo(() => connectorOptionsQuery.data ?? [], [connectorOptionsQuery.data]);
  const [jobKeyword, setJobKeyword] = useState('');
  const [jobPage, setJobPage] = useState(1);
  const [jobPageSize, setJobPageSize] = useState(10);
  const [jobSortField, setJobSortField] = useState<DebeziumJobSortField>('jobName');
  const [jobSortOrder, setJobSortOrder] = useState<SortOrder>('asc');
  const [jobStatusFilter, setJobStatusFilter] = useState<DebeziumJobStatusFilter>('all');
  const [deploymentStatusFilter, setDeploymentStatusFilter] = useState<DebeziumDeploymentStatusFilter>('all');
  const [connectorCreateOpen, setConnectorCreateOpen] = useState(false);
  const [jobCreateOpen, setJobCreateOpen] = useState(false);
  const [editingConnector, setEditingConnector] = useState<DebeziumConnector | null>(null);
  const [editingJob, setEditingJob] = useState<DebeziumCdcJob | null>(null);
  const [viewingDeploymentJob, setViewingDeploymentJob] = useState<DebeziumCdcJob | null>(null);
  const [viewingCdcDetailJob, setViewingCdcDetailJob] = useState<DebeziumCdcJob | null>(null);
  const [viewingRemoteConnector, setViewingRemoteConnector] = useState<DebeziumConnector | null>(null);
  const [pendingDeployJob, setPendingDeployJob] = useState<DebeziumCdcJob | null>(null);
  const [deployConnectorId, setDeployConnectorId] = useState('');
  const [deployMode, setDeployMode] = useState<'normal' | 'recovery' | 'initial' | 'reset-initial'>('normal');
  const [deployOffsetStorageTopic, setDeployOffsetStorageTopic] = useState('');
  const [pendingUninstallJob, setPendingUninstallJob] = useState<DebeziumCdcJob | null>(null);
  const [uninstallConnectorId, setUninstallConnectorId] = useState('');
  const [pendingDeleteConnector, setPendingDeleteConnector] = useState<DebeziumConnector | null>(null);
  const [pendingDeleteJob, setPendingDeleteJob] = useState<DebeziumCdcJob | null>(null);
  const [pendingRemoteDeleteName, setPendingRemoteDeleteName] = useState<string | null>(null);
  const [connectorForm, setConnectorForm] = useState<DebeziumConnectorFormState>(emptyDebeziumConnectorForm);
  const [jobForm, setJobForm] = useState<DebeziumCdcJobFormState>(emptyDebeziumCdcJobForm);
  const [activeTab, setActiveTab] = useState<'connections' | 'jobs'>('connections');
  const requestedJob = requestedJobId > 0 && requestedJobQuery.data?.id === requestedJobId
    ? requestedJobQuery.data
    : null;
  const [appliedJobId, setAppliedJobId] = useState<number | null>(null);
  if (requestedJob && requestedJobId !== appliedJobId) {
    setAppliedJobId(requestedJobId);
    setActiveTab('jobs');
    setJobKeyword(requestedJob.jobName ?? '');
    setJobPage(1);
    setJobStatusFilter('all');
    setDeploymentStatusFilter('all');
  } else if (!requestedJobId && appliedJobId !== null) {
    setAppliedJobId(null);
  }
  const connectorOptionRows = useMemo(() => {
    const byId = new Map<number, DebeziumConnector>();
    for (const connector of connectorOptions) {
      if (connector.id) byId.set(connector.id, connector);
    }
    const selectedConnectorId = Number(deployConnectorId);
    const selectedConnector = connectorRows.find((connector) => connector.id === selectedConnectorId);
    if (selectedConnector?.id) byId.set(selectedConnector.id, selectedConnector);
    return Array.from(byId.values());
  }, [connectorOptions, connectorRows, deployConnectorId]);
  const viewingRemoteConnectorId = viewingRemoteConnector?.id;
  const jobListParams = useMemo<DebeziumJobListParams>(() => {
    const params: DebeziumJobListParams = {
      isPager: 1,
      page: jobPage,
      size: jobPageSize,
      sort: jobSortField,
      order: jobSortOrder,
    };
    const keyword = jobKeyword.trim();
    if (keyword) params.keyword = keyword;
    if (jobStatusFilter !== 'all') params.status = jobStatusFilter;
    if (deploymentStatusFilter !== 'all') params.deploymentStatus = deploymentStatusFilter;
    return params;
  }, [deploymentStatusFilter, jobKeyword, jobPage, jobPageSize, jobSortField, jobSortOrder, jobStatusFilter]);
  const jobs = useQuery({
    queryKey: debeziumJobQueryKey(jobListParams),
    queryFn: () => listDebeziumJobs(jobListParams),
    refetchOnMount: 'always',
  });
  const jobRows = useMemo(() => jobs.data?.list ?? [], [jobs.data?.list]);
  const jobPagination = jobs.data?.pagination;
  const jobTotal = jobPagination?.total ?? jobRows.length;
  const jobPageCount = Math.max(1, jobPagination?.pages ?? Math.ceil(jobTotal / jobPageSize));
  const currentJobPage = Math.min(jobPage, jobPageCount);
  const remoteConnectors = useQuery({
    queryKey: ['debezium-remote-connectors', viewingRemoteConnectorId],
    queryFn: () => listDebeziumRemoteConnectors(viewingRemoteConnectorId ?? 0),
    enabled: Boolean(viewingRemoteConnectorId),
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
    resetJobDeployment.isPending ||
    uninstallJob.isPending ||
    syncJobStatus.isPending ||
    syncAllJobStatus.isPending ||
    checkJobSourceCdc.isPending ||
    checkAllJobSourceCdc.isPending ||
    remoteConnectorAction.isPending ||
    remoteTaskRestart.isPending;
  const initialLoading = !connectors.data && connectors.isLoading && !connectorKeyword;
  const failedDeploymentCount = jobRows.reduce((total, row) => total + (row.deployments ?? []).filter((deployment) => (deployment.deploymentStatus ?? '').toUpperCase() === 'FAILED').length, 0);

  const connectorTotal = connectors.data?.pagination?.total ?? connectorRows.length;
  const connectorPageCount = Math.max(1, connectors.data?.pagination?.pages ?? Math.ceil(connectorTotal / connectorPageSize));
  const currentConnectorPage = Math.min(connectorPage, connectorPageCount);

  function openRemoteConnector(connector: DebeziumConnector) {
    setViewingRemoteConnector(connector);
  }

  async function refetchAll() {
    await Promise.all([connectors.refetch(), connectorOptionsQuery.refetch(), jobs.refetch()]);
  }

  function openCreateConnector() {
    setConnectorForm(emptyDebeziumConnectorForm);
    setConnectorCreateOpen(true);
  }

  function openEditConnector(connector: DebeziumConnector) {
    setConnectorForm({
      connectorName: connector.connectorName ?? '',
      connectUrl: connector.connectUrl ?? '',
      offsetStorageTopic: connector.offsetStorageTopic ?? '',
      description: connector.description ?? '',
      status: connector.status ?? 'ACTIVE',
    });
    setEditingConnector(connector);
  }

  function openCreateJob() {
    setJobForm(emptyDebeziumCdcJobForm);
    setJobCreateOpen(true);
  }

  function handleJobKeywordChange(value: string) {
    setJobKeyword(value);
    setJobPage(1);
  }

  function handleJobSortChange(field: DebeziumJobSortField) {
    if (field === jobSortField) {
      setJobSortOrder((current) => current === 'asc' ? 'desc' : 'asc');
    } else {
      setJobSortField(field);
      setJobSortOrder(field === 'jobName' ? 'asc' : 'desc');
    }
    setJobPage(1);
  }

  function handleJobStatusFilterChange(value: DebeziumJobStatusFilter) {
    setJobStatusFilter(value);
    setJobPage(1);
  }

  function handleDeploymentStatusFilterChange(value: DebeziumDeploymentStatusFilter) {
    setDeploymentStatusFilter(value);
    setJobPage(1);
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
      if (connectorRows.length === 1 && connectorPage > 1) {
        setConnectorPage(connectorPage - 1);
        await Promise.all([connectorOptionsQuery.refetch(), jobs.refetch()]);
      } else {
        await refetchAll();
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Debezium 连接器失败'));
    }
  }

  async function handleCheckConnector(connector: DebeziumConnector) {
    if (!connector.id) return;
    try {
      const ok = await checkConnector.mutateAsync(connector.id);
      await Promise.all([connectors.refetch(), connectorOptionsQuery.refetch()]);
      if (ok) {
        toast.success(`Debezium 连接器「${connector.connectorName}」连通正常`);
        return;
      }
      toast.error(`Debezium 连接器「${connector.connectorName}」不可用`);
    } catch (error) {
      await Promise.all([connectors.refetch(), connectorOptionsQuery.refetch()]);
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
    const availableConnectors = deployableConnectors(job, connectorOptionRows);
    setConnectorOptionKeyword('');
    setPendingDeployJob(job);
    setDeployConnectorId(String(availableConnectors[0]?.id ?? ''));
    setDeployOffsetStorageTopic(availableConnectors[0]?.offsetStorageTopic ?? '');
    setDeployMode('normal');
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
    const connector = deployableConnectors(pendingDeployJob, connectorOptionRows).find((row) => row.id === connectorId);
    if (!connector) {
      toast.error('该部署作业已部署到所选 Debezium 连接器，请先卸载后再重新部署');
      return;
    }
    try {
      const snapshotMode = deployMode === 'recovery' ? 'schema_only_recovery' : deployMode === 'initial' || deployMode === 'reset-initial' ? 'initial' : undefined;
      if (deployMode === 'reset-initial') {
        const result = await resetJobDeployment.mutateAsync({
          jobId,
          connectorId,
          offsetStorageTopic: deployOffsetStorageTopic.trim() || undefined,
        });
        const steps = Array.isArray(result?.steps) ? result.steps.join('；') : '重置完成';
        toast.success(steps);
      }
      const ok = await deployJob.mutateAsync({ jobId, connectorId, snapshotMode });
      await jobs.refetch();
      if (ok) {
        toast.success(`部署作业「${pendingDeployJob?.jobName ?? ''}」已部署到 ${connector?.connectorName ?? 'Kafka Connect'}`);
        setPendingDeployJob(null);
        setConnectorOptionKeyword('');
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
      const result = await syncAllJobStatus.mutateAsync();
      await jobs.refetch();
      if (result.failed) {
        toast.warning(`部署状态同步完成：成功 ${result.succeeded ?? 0}，失败 ${result.failed}`);
      } else {
        toast.success(`全部部署作业状态已同步，共 ${result.succeeded ?? 0} 个`);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '一键同步部署作业状态失败'));
    }
  }

  async function handleCheckJobSourceCdc(job: DebeziumCdcJob) {
    if (!job.id) return;
    try {
      await checkJobSourceCdc.mutateAsync(job.id);
      await jobs.refetch();
      toast.success(`部署作业「${job.jobName}」源表 CDC 检测完成`);
    } catch (error) {
      await jobs.refetch();
      toast.error(getErrorMessage(error, '源表 CDC 检测失败'));
    }
  }

  async function handleCheckAllJobSourceCdc() {
    try {
      const result = await checkAllJobSourceCdc.mutateAsync();
      await jobs.refetch();
      if (result.failed) {
        toast.warning(`源表 CDC 检测完成：成功 ${result.succeeded ?? 0}，失败 ${result.failed}`);
      } else {
        toast.success(`源表 CDC 批量检测完成，共 ${result.succeeded ?? 0} 个`);
      }
    } catch (error) {
      await jobs.refetch();
      toast.error(getErrorMessage(error, '源表 CDC 批量检测失败'));
    }
  }

  async function handleRemoteConnectorAction(action: DebeziumRemoteConnectorAction, name?: string) {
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
    initialLoading ? <ResourcePanelSkeleton /> :
    <div className="grid gap-5">
      <div className="flex gap-2" aria-label="管理视图">
        <Button size="sm" variant={activeTab === 'connections' ? 'primary' : 'secondary'} aria-pressed={activeTab === 'connections'} onClick={() => setActiveTab('connections')}>连接</Button>
        <Button size="sm" variant={activeTab === 'jobs' ? 'primary' : 'secondary'} aria-pressed={activeTab === 'jobs'} onClick={() => setActiveTab('jobs')}>部署作业</Button>
      </div>
      {activeTab === 'connections' ? (
      <div className="overflow-hidden border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-5 py-5 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Cable className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-bold text-foreground">Debezium CDC</h3>
            </div>
            <p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-muted-foreground">
              管理 Debezium 连接器；部署作业在独立列表中管理，可部署到多个实例。
            </p>
          </div>
          <Button size="sm" variant="primary" className="shrink-0" onClick={openCreateConnector}>添加 Debezium 连接器</Button>
        </div>

        <div className="min-w-0">
          <div className="flex flex-col gap-3 border-b border-border-subtle p-4 md:flex-row md:items-center md:justify-between">
            <div className="relative max-w-sm flex-1">
              <SearchInput
                onChange={(value) => {
                  setConnectorKeyword(value);
                  setConnectorPage(1);
                }}
                placeholder="搜索 Debezium 连接器名称、地址或描述"
                value={connectorKeyword}
              />
            </div>
          </div>
          <div className="overflow-hidden">
            <div className="w-full">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.5fr)_minmax(0,0.5fr)_minmax(0,0.7fr)_12rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
                <span>名称</span>
                <span>Kafka Connect 地址</span>
                <span className="text-right">连接状态</span>
                <span className="text-right">启用状态</span>
                <span>更新时间</span>
                <span className="text-right">操作</span>
              </div>
              {connectorRows.length ? (
                connectorRows.map((row) => (
                  <div key={row.id} className="grid cursor-pointer grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,0.5fr)_minmax(0,0.5fr)_minmax(0,0.7fr)_12rem] items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-sm transition hover:bg-slate-50" onClick={() => openRemoteConnector(row)}>
                    <div className="min-w-0">
                      <Tooltip asChild content={row.connectorName}><div className="break-words font-bold text-slate-900">{row.connectorName}</div></Tooltip>
                      {row.description ? <Tooltip asChild content={row.description}><div className="mt-1 break-words text-xs font-medium text-slate-400">{row.description}</div></Tooltip> : null}
                    </div>
                    <Tooltip asChild content={row.connectUrl}><span className="min-w-0 break-all text-slate-600">{row.connectUrl}</span></Tooltip>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.connectionStatus)} /></span>
                    <span className="text-right"><ConnectionStatusBadge status={row.status === 'INACTIVE' ? '停用' : '启用'} /></span>
                    <Tooltip asChild content={formatDateTime(row.updatedAt)}><span className="min-w-0 break-words text-xs font-medium text-slate-500">{formatDateTime(row.updatedAt)}</span></Tooltip>
                    <span className="flex justify-end gap-2" onClick={(event) => event.stopPropagation()}>
                      <ResourceActionButton disabled={!row.id} label="详情" onClick={() => openRemoteConnector(row)}><ListTree className="h-3.5 w-3.5" /></ResourceActionButton>
                      <ResourceActionButton disabled={saving} label="检测服务" onClick={() => void handleCheckConnector(row)}><Activity className="h-3.5 w-3.5" /></ResourceActionButton>
                      <ResourceActionButton label="编辑" onClick={() => openEditConnector(row)}><Pencil className="h-3.5 w-3.5" /></ResourceActionButton>
                      <ResourceActionButton tone="danger" label="删除" onClick={() => setPendingDeleteConnector(row)}><Trash2 className="h-3.5 w-3.5" /></ResourceActionButton>
                    </span>
                  </div>
                ))
              ) : (
                <EmptyRow message={connectorTotal === 0 && !connectorKeyword.trim() ? '暂无 Debezium 连接器，请先添加 Kafka Connect 地址。' : '没有匹配的 Debezium 连接器'} />
              )}
            </div>
          </div>
          <TablePagination
            disabled={connectors.isFetching || saving}
            end={Math.min(currentConnectorPage * connectorPageSize, connectorTotal)}
            onPageChange={setConnectorPage}
            onPageSizeChange={(size) => {
              setConnectorPage(1);
              setConnectorPageSize(size);
            }}
            page={currentConnectorPage}
            pageCount={connectorPageCount}
            pageSize={connectorPageSize}
            start={connectorTotal === 0 ? 0 : (currentConnectorPage - 1) * connectorPageSize + 1}
            total={connectorTotal}
          />
        </div>
      </div>

      ) : (
        <div className="grid gap-3">
          {jobs.error ? <div role="alert" className="text-sm text-red-600">{getErrorMessage(jobs.error, '读取部署作业失败')}</div> : null}
      <DebeziumDeploymentJobsPanel
        onImportJob={(contents) => {
          setJobForm(importDebeziumJob(contents));
          setJobCreateOpen(true);
          toast.info('已读取配置，请确认作业名称和连接配置后添加');
        }}
        onExportJob={(job) => {
          try { exportDebeziumJob(job); }
          catch (error) { toast.error(getErrorMessage(error, '导出部署作业失败')); }
        }}
        refreshing={jobs.isFetching}
        onRefresh={() => void jobs.refetch()}
        connector={null}
        connectorRows={connectorOptionRows}
        failedDeploymentCount={failedDeploymentCount}
        jobKeyword={jobKeyword}
        jobPage={currentJobPage}
        jobPageCount={jobPageCount}
        jobPageSize={jobPageSize}
        jobStatusFilter={jobStatusFilter}
        jobs={jobRows}
        jobSortField={jobSortField}
        jobSortOrder={jobSortOrder}
        jobTotal={jobTotal}
        deploymentStatusFilter={deploymentStatusFilter}
        onCreateJob={openCreateJob}
        onDeleteJob={setPendingDeleteJob}
        onDeployJob={openDeployJob}
        onEditJob={openEditJob}
        onJobCdcCheck={(job) => void handleCheckJobSourceCdc(job)}
        onJobKeywordChange={handleJobKeywordChange}
        onJobPageChange={setJobPage}
        onJobPageSizeChange={(size) => {
          setJobPage(1);
          setJobPageSize(size);
        }}
        onJobStatusFilterChange={handleJobStatusFilterChange}
        onJobSortChange={handleJobSortChange}
        onDeploymentStatusFilterChange={handleDeploymentStatusFilterChange}
        onJobStatusSync={(job) => void handleSyncJobDeploymentStatus(job)}
        onSyncAllJobs={() => void handleSyncAllJobDeploymentStatus()}
        onSyncAllJobSourceCdc={() => void handleCheckAllJobSourceCdc()}
        onUninstallJob={openUninstallJob}
        onViewCdcDetail={setViewingCdcDetailJob}
        onViewDeploymentJob={setViewingDeploymentJob}
        saving={saving}
      />

        </div>
      )}

      <DebeziumConnectorFormModal disabled={saving} form={connectorForm} onFormChange={setConnectorForm} onOpenChange={setConnectorCreateOpen} onSubmit={handleCreateConnector} open={connectorCreateOpen} submitLabel="添加" title="添加 Debezium 连接器" />
      <DebeziumConnectorFormModal disabled={saving} form={connectorForm} onFormChange={setConnectorForm} onOpenChange={(open) => { if (!open) setEditingConnector(null); }} onSubmit={handleUpdateConnector} open={Boolean(editingConnector)} submitLabel="保存" title={`编辑 ${editingConnector?.connectorName ?? ''}`} />
      <DebeziumCdcJobFormModal disabled={saving} form={jobForm} onFormChange={setJobForm} onOpenChange={setJobCreateOpen} onSubmit={handleCreateJob} open={jobCreateOpen} submitLabel="添加" title="添加部署作业" />
      <DebeziumCdcJobFormModal disabled={saving} form={jobForm} onFormChange={setJobForm} onOpenChange={(open) => { if (!open) setEditingJob(null); }} onSubmit={handleUpdateJob} open={Boolean(editingJob)} submitLabel="保存" title={`编辑 ${editingJob?.jobName ?? ''}`} />
      <RemoteConnectorsModal
        actionDisabled={saving}
        connector={viewingRemoteConnector}
        data={remoteConnectors.data ?? []}
        error={remoteConnectors.error}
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
      <DeployCdcJobModal
        connectors={deployableConnectors(pendingDeployJob, connectorOptionRows)}
        disabled={saving}
        job={pendingDeployJob}
        mode={deployMode}
        connectorKeyword={connectorOptionKeyword}
        offsetStorageTopic={deployOffsetStorageTopic}
        onClose={() => {
          setPendingDeployJob(null);
          setConnectorOptionKeyword('');
        }}
        onConnectorChange={(value) => {
          setDeployConnectorId(value);
          setDeployOffsetStorageTopic(connectorOptionRows.find((connector) => String(connector.id) === value)?.offsetStorageTopic ?? '');
        }}
        onConnectorKeywordChange={setConnectorOptionKeyword}
        onModeChange={setDeployMode}
        onOffsetStorageTopicChange={setDeployOffsetStorageTopic}
        onSubmit={handleDeployJob}
        selectedConnectorId={deployConnectorId}
      />
      <DeploymentDetailsModal job={viewingDeploymentJob} onClose={() => setViewingDeploymentJob(null)} />
      <SourceCdcDetailsModal job={viewingCdcDetailJob} onClose={() => setViewingCdcDetailJob(null)} />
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
