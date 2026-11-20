'use client';

import { TablePagination } from '@/components/data-display/table-shell';
import { Badge, Button, ConfirmModal, Modal, Tooltip } from '@/components/ui';
import { FloatingMenu } from '@/components/ui/floating-menu';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { GatewayResourceFields } from '@/features/resource-center/components/gateway-resource-fields';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import { canCheckGateway, gatewayActions } from '@/features/resource-center/lib/gateway-actions';
import { gatewayResourceError } from '@/features/resource-center/lib/gateway-resources';
import {
  connectionStatusLabel,
  emptyFlinkRuntimeForm,
  formFromFlinkRuntime,
  normalizeFlinkRuntimeForm,
} from '@/features/resource-center/lib/resource-center-forms';
import {
  exportRuntime,
  importRuntime,
  runtimeFileLimit,
} from '@/features/resource-center/lib/runtime-transfer';
import { downloadBlob } from '@/shared/browser/download';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import {
  exportFlinkRuntimeKubeConfig,
  useCheckFlinkGateway,
  useCheckFlinkRuntime,
  useCreateFlinkRuntime,
  useDeleteFlinkRuntime,
  useForceCleanupFlinkSessionRuntime,
  useStartFlinkSessionGateway,
  useStartFlinkSessionRuntime,
  useStopFlinkSessionGateway,
  useStopFlinkSessionRuntime,
  useUpdateFlinkGatewayResources,
  useUpdateFlinkRuntime,
  type FlinkRuntimeRequest,
  type FlinkRuntimeResponse,
  type GatewayResourceRequest,
} from '@/shared/api';
import { getStoredTenantSlug } from '@/shared/tenant/storage';
import { useAuthStore } from '@/stores/auth-store';
import { useWorkspacePermissions, hasWorkspacePermission } from '@/shared/auth/workspace-permissions';
import { Activity, ExternalLink, MoreHorizontal, Pencil, Search, Waypoints } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from '@/lib/toast';
import { FlinkRuntimeFormModal } from '../components/flink-runtime-form-modal';
import { FlinkRuntimeLogsModal } from '../components/flink-runtime-logs-modal';
import { RuntimeReferencesModal } from '../components/runtime-references-modal';
import { useRuntimeSettings } from '../hooks/use-runtime-settings';
import Link from 'next/link';

function serviceExposureTypeLabel(value?: string) {
  const labels: Record<string, string> = {
    CLUSTER_IP: 'ClusterIP',
    NODE_PORT: 'NodePort',
    LOAD_BALANCER: 'LoadBalancer',
  };
  return value ? (labels[value] ?? value) : '-';
}

function runtimeAddressLabel(runtime: FlinkRuntimeResponse) {
  if (runtime.clusterType === 'kubernetes' && runtime.deploymentMode === 'session' && runtime.address)
    return runtime.address;
  if (runtime.clusterType === 'kubernetes') {
    return serviceExposureTypeLabel(runtime.serviceExposureType);
  }
  return runtime.address ?? '-';
}

function runtimeDeploymentLabel(runtime: FlinkRuntimeResponse) {
  if (runtime.clusterType === 'kubernetes') {
    return runtime.deploymentMode === 'session' ? 'Kubernetes Session' : 'Kubernetes Application';
  }
  return 'Standalone Session';
}

function supportsRuntimeLogs(runtime: FlinkRuntimeResponse) {
  return runtime.deploymentMode === 'session' && Boolean(runtime.address) && runtime.status === 'RUNNING';
}

function hasRuntimeConfigurationChanges(runtime: FlinkRuntimeResponse, data: FlinkRuntimeRequest) {
  const before = normalizeFlinkRuntimeForm(formFromFlinkRuntime(runtime), runtime);
  const after = normalizeFlinkRuntimeForm(data, runtime);
  const configurationKeys: (keyof FlinkRuntimeRequest)[] = [
    'clusterType', 'deploymentMode', 'namespaceName', 'serviceAccount', 'image', 'imagePullPolicy',
    'serviceExposureType', 'gatewayAutoStart', 'gatewayCpuRequest', 'gatewayCpuLimit',
    'gatewayMemoryRequestMiB', 'gatewayMemoryLimitMiB', 'gatewayHeapMiB', 'kubeConfigRef',
    'podTemplate', 'flinkConfig', 'defaultJobManagerMemory',
    'defaultJobManagerCpu', 'defaultTaskManagerMemory', 'defaultTaskManagerCpu', 'defaultTaskSlots',
    'maxTaskManagers',
  ];
  return configurationKeys.some((key) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null));
}

export function FlinkRuntimePanel() {
  const hasToken = useAuthStore((state) => state.authenticated);
  const workspacePermissions = useWorkspacePermissions();
  const canManage = ['flink-runtime:create', 'flink-runtime:update', 'flink-runtime:delete', 'flink-runtime:session', 'flink-runtime:gateway']
    .some((permission) => hasWorkspacePermission(workspacePermissions.data, permission));
  const runtimeSettings = useRuntimeSettings(hasToken);
  const checkFlinkRuntime = useCheckFlinkRuntime();
  const checkFlinkGateway = useCheckFlinkGateway();
  const createFlinkRuntime = useCreateFlinkRuntime();
  const updateFlinkRuntime = useUpdateFlinkRuntime();
  const deleteFlinkRuntime = useDeleteFlinkRuntime();
  const startSession = useStartFlinkSessionRuntime();
  const stopSession = useStopFlinkSessionRuntime();
  const forceCleanupSession = useForceCleanupFlinkSessionRuntime();
  const startGateway = useStartFlinkSessionGateway();
  const stopGateway = useStopFlinkSessionGateway();
  const runtimes = useMemo(() => runtimeSettings.runtimes.data?.list ?? [], [runtimeSettings.runtimes.data]);
  const [checkingRuntimeId, setCheckingRuntimeId] = useState<number | null>(null);
  const mutating =
    createFlinkRuntime.isPending ||
    updateFlinkRuntime.isPending ||
    deleteFlinkRuntime.isPending ||
    startSession.isPending ||
    stopSession.isPending ||
    startGateway.isPending ||
    stopGateway.isPending ||
    forceCleanupSession.isPending;
  const initialLoading =
    hasToken &&
    !runtimeSettings.runtimes.data &&
    (runtimeSettings.runtimes.isLoading || runtimeSettings.runtimes.isFetching);

  async function handleCheckGateway(cluster: FlinkRuntimeResponse) {
    if (!cluster.id) return;
    setCheckingRuntimeId(cluster.id);
    try {
      const status = await checkFlinkGateway.mutateAsync({ id: cluster.id });
      await runtimeSettings.runtimes.refetch();
      if (status === 'RUNNING') toast.success(`「${cluster.clusterName}」SQL Gateway 检查通过`);
      else if (status === 'NOT_CONFIGURED') toast.warning('SQL Gateway 未配置地址');
      else toast.error(`「${cluster.clusterName}」SQL Gateway 不可用，请检查地址和服务状态`);
    } catch (error) {
      toast.error(getErrorMessage(error, '检查 SQL Gateway 失败'));
    } finally {
      setCheckingRuntimeId(null);
    }
  }

  async function handleCheckRuntime(cluster: FlinkRuntimeResponse) {
    if (!cluster.id) return;
    setCheckingRuntimeId(cluster.id);
    try {
      const result = await checkFlinkRuntime.mutateAsync({ id: cluster.id });
      await runtimeSettings.runtimes.refetch();
      const isK8sApp = cluster.clusterType === 'kubernetes' && cluster.deploymentMode === 'application';
      if (result.clusterReachable) {
        if (isK8sApp) {
          toast.success(
            `K8s 配置「${cluster.clusterName}」检测通过，Namespace ${cluster.namespaceName ?? '-'} 可达`,
          );
        } else {
          const gatewayMessage =
            result.gatewayStatus === 'RUNNING'
              ? '，SQL Gateway 正常'
              : result.gatewayStatus === 'UNREACHABLE'
                ? '，SQL Gateway 不可用'
                : '';
          toast.success(
            `连接「${cluster.clusterName}」检测通过，Flink ${result.flinkVersion ?? '2.x'}${gatewayMessage}`,
          );
          if (result.failureReason) toast.warning(result.failureReason);
        }
        return;
      }
      if (isK8sApp) {
        toast.error(result.failureReason || `K8s 配置「${cluster.clusterName}」不可用`);
        return;
      }
      toast.error(
        result.failureReason ||
          (result.flinkVersion
            ? `连接「${cluster.clusterName}」不可用，当前版本 ${result.flinkVersion}；RayFlow 仅支持 Flink 2.x`
            : `连接「${cluster.clusterName}」不可用，请检查 REST 地址`),
      );
    } catch (error) {
      await runtimeSettings.runtimes.refetch();
      toast.error(getErrorMessage(error, '检测 Flink 运行时失败'));
    } finally {
      setCheckingRuntimeId(null);
    }
  }

  async function handleCreateRuntime(data: FlinkRuntimeRequest) {
    try {
      await createFlinkRuntime.mutateAsync({ data });
      await runtimeSettings.runtimes.refetch();
      toast.success(`Flink 运行时「${data.clusterName}」已添加`);
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Flink 运行时失败'));
      return false;
    }
  }

  async function handleUpdateRuntime(runtime: FlinkRuntimeResponse, data: FlinkRuntimeRequest) {
    if (!runtime.id) {
      toast.error(`未找到 Flink 运行时「${runtime.clusterName ?? '-'}」`);
      return false;
    }
    try {
      await updateFlinkRuntime.mutateAsync({ id: runtime.id, data });
      await runtimeSettings.runtimes.refetch();
      if (
        runtime.clusterType === 'kubernetes' && runtime.deploymentMode === 'session' &&
        hasRuntimeConfigurationChanges(runtime, data)
      ) {
        if (runtime.status === 'RUNNING') {
          toast.warning(`Flink 运行时「${data.clusterName}」配置已保存并标记待重启；重启会中断正在运行的作业`);
        } else if (runtime.status === 'STOPPED') {
          toast.info(`Flink 运行时「${data.clusterName}」配置已保存，下次启动 Session 时生效`);
        } else {
          toast.warning(`Flink 运行时「${data.clusterName}」配置已保存；请确认 Session 状态，并在运行时重启后应用新配置`);
        }
      } else {
        toast.success(`Flink 运行时「${data.clusterName}」已更新`);
      }
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Flink 运行时失败'));
      return false;
    }
  }

  async function handleDeleteRuntime(runtime: FlinkRuntimeResponse) {
    if (!runtime.id) {
      toast.error(`未找到 Flink 运行时「${runtime.clusterName ?? '-'}」`);
      return false;
    }
    try {
      await deleteFlinkRuntime.mutateAsync({ id: runtime.id });
      await runtimeSettings.runtimes.refetch();
      toast.success(`Flink 运行时「${runtime.clusterName}」已删除`);
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Flink 运行时失败'));
      return false;
    }
  }

  async function handleSession(runtime: FlinkRuntimeResponse, action: 'start' | 'stop') {
    if (!runtime.id) return false;
    try {
      const result = await (action === 'start' ? startSession : stopSession).mutateAsync({ id: runtime.id });
      await runtimeSettings.runtimes.refetch();
      if (result.clusterStatus === 'UNREACHABLE')
        toast.error(result.failureReason || 'Session 状态不可用，请检查连接');
      else if (result.clusterStatus === 'RUNNING' && result.failureReason)
        toast.warning(result.failureReason);
      else toast.success(action === 'start' ? 'Session 启动请求已处理' : 'Session 停止请求已处理');
      return true;
    } catch (error) {
      await runtimeSettings.runtimes.refetch();
      toast.error(getErrorMessage(error, 'Session 操作失败'));
      return false;
    }
  }

  async function handleForceCleanup(runtime: FlinkRuntimeResponse) {
    if (!runtime.id) return false;
    try {
      const result = await forceCleanupSession.mutateAsync({ id: runtime.id });
      await runtimeSettings.runtimes.refetch();
      if (result.failureReason) toast.warning(result.failureReason);
      else toast.success(`「${runtime.clusterName}」Session 资源已清理，可以重新启动`);
      return true;
    } catch (error) {
      await runtimeSettings.runtimes.refetch();
      toast.error(getErrorMessage(error, '强制清理 Session 资源失败'));
      return false;
    }
  }

  // Recover from transient probe failures too; do not poll stopped or healthy runtimes.
  async function handleGateway(runtime: FlinkRuntimeResponse, action: 'start' | 'stop') {
    if (!runtime.id) return false;
    try {
      const result = await (action === 'start' ? startGateway : stopGateway).mutateAsync({ id: runtime.id });
      await runtimeSettings.runtimes.refetch();
      if (result.failureReason) toast.warning(result.failureReason);
      else
        toast.success(
          action === 'start' ? 'SQL Gateway 启动请求已处理' : 'SQL Gateway 关闭请求已处理，Session 保持运行',
        );
      return true;
    } catch (error) {
      await runtimeSettings.runtimes.refetch();
      toast.error(getErrorMessage(error, 'SQL Gateway 操作失败'));
      return false;
    }
  }

  const { mutateAsync: checkSessionStatus } = checkFlinkRuntime;
  const { refetch: refetchRuntimes } = runtimeSettings.runtimes;
  useEffect(() => {
    const pending = runtimes.filter(
      (runtime) =>
        runtime.clusterType === 'kubernetes' &&
        runtime.deploymentMode === 'session' &&
        (['STARTING', 'STOPPING', 'UNREACHABLE'].includes(runtime.status ?? '') ||
          (runtime.status === 'RUNNING' &&
            ['STARTING', 'STOPPING', 'UNREACHABLE'].includes(runtime.gatewayStatus ?? ''))),
    );
    if (!canManage || pending.length === 0) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        for (const runtime of pending) {
          if (cancelled) return;
          if (runtime.id) {
            try {
              await checkSessionStatus({ id: runtime.id });
            } catch {
              /* One unavailable runtime must not starve the others. */
            }
          }
        }
        if (!cancelled) await refetchRuntimes();
      } catch {
        /* Keep the last state and retry; manual check exposes diagnostics. */
      }
      if (!cancelled) timer = setTimeout(() => void poll(), 10000);
    }
    timer = setTimeout(() => void poll(), 5000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [canManage, runtimes, checkSessionStatus, refetchRuntimes]);

  return (
    <FlinkRuntimeContent
      checkingRuntimeId={checkingRuntimeId}
      canManage={canManage}
      initialLoading={initialLoading}
      mutating={mutating}
      onCheck={handleCheckRuntime}
      onCheckGateway={handleCheckGateway}
      onCreate={handleCreateRuntime}
      onDelete={handleDeleteRuntime}
      onUpdate={handleUpdateRuntime}
      onSession={handleSession}
      onForceCleanup={handleForceCleanup}
      onGateway={handleGateway}
      forceCleanupPending={forceCleanupSession.isPending}
      runtimes={runtimes}
    />
  );
}

function FlinkRuntimeContent({
  canManage,
  checkingRuntimeId,
  initialLoading,
  mutating,
  onCheck,
  onCheckGateway,
  onCreate,
  onDelete,
  onUpdate,
  onSession,
  onForceCleanup,
  onGateway,
  forceCleanupPending,
  runtimes,
}: {
  canManage: boolean;
  checkingRuntimeId: number | null;
  initialLoading: boolean;
  mutating: boolean;
  onCheck: (runtime: FlinkRuntimeResponse) => Promise<void>;
  onCheckGateway: (runtime: FlinkRuntimeResponse) => Promise<void>;
  onCreate: (data: FlinkRuntimeRequest) => Promise<boolean>;
  onDelete: (runtime: FlinkRuntimeResponse) => Promise<boolean>;
  onUpdate: (runtime: FlinkRuntimeResponse, data: FlinkRuntimeRequest) => Promise<boolean>;
  onSession: (runtime: FlinkRuntimeResponse, action: 'start' | 'stop') => Promise<boolean>;
  onForceCleanup: (runtime: FlinkRuntimeResponse) => Promise<boolean>;
  onGateway: (runtime: FlinkRuntimeResponse, action: 'start' | 'stop') => Promise<boolean>;
  forceCleanupPending: boolean;
  runtimes: FlinkRuntimeResponse[];
}) {
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const [importNotice, setImportNotice] = useState(false);
  const [exportingRuntime, setExportingRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [includePodTemplate, setIncludePodTemplate] = useState(false);
  const [includeKubeConfig, setIncludeKubeConfig] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportInFlight = useRef(false);
  const exportMounted = useRef(true);
  useEffect(() => {
    exportMounted.current = true;
    return () => {
      exportMounted.current = false;
    };
  }, []);
  const [editingRuntime, setEditingRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [referenceRuntime, setReferenceRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [pendingDeleteRuntime, setPendingDeleteRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [pendingStopRuntime, setPendingStopRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [pendingForceCleanupRuntime, setPendingForceCleanupRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [pendingStopGateway, setPendingStopGateway] = useState<FlinkRuntimeResponse | null>(null);
  const [gatewayConfigRuntime, setGatewayConfigRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [gatewayConfig, setGatewayConfig] = useState<GatewayResourceRequest>({});
  const updateGatewayResources = useUpdateFlinkGatewayResources();
  const [actionMenuId, setActionMenuId] = useState<number | null>(null);
  const actionMenuTriggerRef = useRef<HTMLElement | null>(null);
  const [logRuntime, setLogRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [form, setForm] = useState<FlinkRuntimeRequest>(emptyFlinkRuntimeForm);
  const filteredRuntimes = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return runtimes;
    return runtimes.filter((runtime) =>
      [
        runtime.clusterName,
        runtime.description,
        runtime.clusterType,
        runtime.deploymentMode,
        runtime.address,
        runtime.gatewayAddress,
        runtime.serviceExposureType,
        runtime.flinkVersion,
        runtime.jarBaseline,
        runtime.status,
      ]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [keyword, runtimes]);
  const total = filteredRuntimes.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const paginatedRuntimes = useMemo(
    () => filteredRuntimes.slice((page - 1) * pageSize, page * pageSize),
    [filteredRuntimes, page, pageSize],
  );
  const selectedRuntime =
    paginatedRuntimes.find((runtime) => runtime.id === selectedId) ?? paginatedRuntimes[0];
  function openCreate() {
    setImportNotice(false);
    setForm(emptyFlinkRuntimeForm);
    setCreateOpen(true);
  }

  function openEdit(runtime: FlinkRuntimeResponse) {
    setForm(formFromFlinkRuntime(runtime));
    setEditingRuntime(runtime);
  }

  async function handleCreate() {
    if (runtimes.some((runtime) => runtime.clusterName?.trim() === form.clusterName.trim())) {
      toast.error('运行时名称已存在，请修改名称');
      return;
    }
    if (
      form.clusterType === 'kubernetes' &&
      form.deploymentMode === 'session' &&
      form.gatewayAutoStart !== false &&
      gatewayResourceError(form)
    ) {
      toast.error(gatewayResourceError(form));
      return;
    }
    if (!(await onCreate(normalizeFlinkRuntimeForm(form)))) return;
    setCreateOpen(false);
    setSelectedId(null);
    setForm(emptyFlinkRuntimeForm);
  }

  async function handleUpdate() {
    if (
      form.clusterType === 'kubernetes' &&
      form.deploymentMode === 'session' &&
      form.gatewayAutoStart !== false &&
      gatewayResourceError(form)
    ) {
      toast.error(gatewayResourceError(form));
      return;
    }
    if (!editingRuntime) return;
    if (!(await onUpdate(editingRuntime, normalizeFlinkRuntimeForm(form, editingRuntime)))) return;
    setEditingRuntime(null);
    setForm(emptyFlinkRuntimeForm);
  }

  async function handleDelete() {
    if (!pendingDeleteRuntime) return false;
    if (!(await onDelete(pendingDeleteRuntime))) return false;
    if (selectedId === pendingDeleteRuntime.id) {
      setSelectedId(null);
    }
    setPendingDeleteRuntime(null);
    return true;
  }

  return initialLoading ? (
    <ResourcePanelSkeleton />
  ) : (
    <div className="grid gap-5">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-5 py-5 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Waypoints className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-bold text-foreground">Flink 运行时</h3>
            </div>
            <p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-muted-foreground">
              维护 Flink Standalone / Kubernetes 运行环境，用于作业开发、提交和运行状态检测。
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/resource-center?tab=flink&view=flink-metrics-guide"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-primary"
            >
              <Activity className="h-3.5 w-3.5" />指标监控指南
            </Link>
            <input
              ref={importFileRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              aria-label="导入 Flink 运行时配置"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file || !canManage || mutating) return;
                try {
                  if (file.size > runtimeFileLimit) throw new Error('配置文件不能超过 1 MiB');
                  const imported = importRuntime(
                    await file.text(),
                    runtimes.map((runtime) => runtime.clusterName ?? ''),
                  );
                  setForm({ ...emptyFlinkRuntimeForm, ...imported });
                  setImportNotice(true);
                  setCreateOpen(true);
                } catch (error) {
                  toast.error(getErrorMessage(error, '导入配置失败'));
                }
              }}
            />
            <Button
              size="sm"
              disabled={!canManage || mutating}
              onClick={() => importFileRef.current?.click()}
            >
              导入配置
            </Button>
            <Button size="sm" variant="primary" disabled={!canManage || mutating} onClick={openCreate}>
              添加 Flink 运行时
            </Button>
          </div>
        </div>
        <div className="border-b border-border-subtle p-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={keyword}
              onChange={(event) => {
                setKeyword(event.target.value);
                setSelectedId(null);
                setPage(1);
              }}
              placeholder="搜索 Flink 运行时"
              className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
        </div>
        <div className="overflow-hidden">
          <div className="w-full">
            <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,0.5fr)_minmax(0,0.5fr)_16rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
              <span>名称</span>
              <span>部署模式</span>
              <span>入口</span>
              <span>SQL Gateway</span>
              <span>版本</span>
              <span className="text-right">运行状态</span>
              <span className="text-right">操作</span>
            </div>
            {paginatedRuntimes.length > 0 ? (
              paginatedRuntimes.map((runtime) => {
                const selected = selectedRuntime?.id === runtime.id;
                const gatewayAction = gatewayActions(runtime.status, runtime.gatewayStatus);
                return (
                  <div
                    key={runtime.id}
                    onClick={() => {
                      setSelectedId(runtime.id ?? null);
                      if (canManage && !mutating && runtime.clusterScope !== 'PLATFORM') {
                        openEdit(runtime);
                      }
                    }}
                    className={cn(
                      'grid w-full cursor-pointer grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,0.5fr)_minmax(0,0.5fr)_16rem] items-center gap-4 border-b border-border-subtle px-5 py-3 last:border-b-0 text-left text-sm transition-colors',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="break-words font-bold text-slate-900">
                        {runtime.id != null ? (
                          <span className="mr-2 inline-flex align-middle rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                            ID {runtime.id}
                          </span>
                        ) : null}
                        {runtime.clusterName}
                        {runtime.clusterScope === 'PLATFORM' ? (
                          <Badge tone="info" className="ml-2 shrink-0 text-[10px]">
                            系统
                          </Badge>
                        ) : null}
                      </div>
                      {runtime.description?.trim() ? (
                        <Tooltip
                          asChild
                          content={runtime.description}
                          tooltipClassName="max-w-[min(24rem,calc(100vw-2rem))] whitespace-pre-wrap break-words"
                        >
                          <p className="mt-1 truncate text-xs text-muted-foreground">{runtime.description}</p>
                        </Tooltip>
                      ) : null}
                    </div>
                    <span className="min-w-0 break-words text-slate-600">
                      {runtimeDeploymentLabel(runtime)}
                    </span>
                    <span className="min-w-0 break-all text-slate-600">{runtimeAddressLabel(runtime)}</span>
                    <div className="min-w-0 break-all text-slate-600">
                      <div>{runtime.gatewayAddress ?? '-'}</div>
                    </div>
                    <span className="min-w-0 break-words text-slate-600">{runtime.flinkVersion ?? '-'}</span>
                    <span className="text-right">
                      <span className="inline-flex items-center justify-end gap-2">
                        <ConnectionStatusBadge status={connectionStatusLabel(runtime.status)} />
                        {runtime.pendingRestart ? <Badge tone="warning">待重启</Badge> : null}
                      </span>
                    </span>
                    <span className="flex justify-end gap-2">
                      {supportsRuntimeLogs(runtime) ? (
                        <Tooltip content="打开 Flink UI">
                          <Button size="icon" className="h-7 w-7" aria-label="打开 Flink UI" asChild>
                            <a
                              href={`/api/flink/runtimes/${runtime.id}/ui/`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                        </Tooltip>
                      ) : null}
                      <ResourceActionButton
                        disabled={!canManage || checkingRuntimeId === runtime.id || mutating}
                        label="测试连接"
                        onClick={(event) => {
                          event.stopPropagation();
                          void onCheck(runtime);
                        }}
                      >
                        <Activity className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                      <ResourceActionButton
                        disabled={!canManage || mutating || runtime.clusterScope === 'PLATFORM'}
                        label={runtime.clusterScope === 'PLATFORM' ? '系统内置运行时不可编辑' : '编辑'}
                        onClick={(event) => {
                          event.stopPropagation();
                          openEdit(runtime);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                      <div onClick={(event) => event.stopPropagation()}>
                        <ResourceActionButton
                          label="更多操作"
                          aria-haspopup="menu"
                          aria-expanded={actionMenuId === runtime.id}
                          onClick={(event) => {
                            actionMenuTriggerRef.current = event.currentTarget;
                            setActionMenuId(actionMenuId === runtime.id ? null : (runtime.id ?? null));
                          }}
                        >
                          <MoreHorizontal className="h-3.5 w-3.5" />
                        </ResourceActionButton>
                        <FloatingMenu
                          align="end"
                          width={224}
                          open={actionMenuId === runtime.id}
                          triggerRef={actionMenuTriggerRef}
                          onClose={() => setActionMenuId(null)}
                          className="overflow-y-auto py-1 text-left"
                          role="menu"
                        >
                          {[
                            ...(supportsRuntimeLogs(runtime)
                              ? [
                                  {
                                    label: '查看运行日志',
                                    disabled: false,
                                    run: () => setLogRuntime(runtime),
                                  },
                                ]
                              : []),
                            {
                              label: '查看引用作业',
                              disabled: false,
                              run: () => setReferenceRuntime(runtime),
                            },
                            {
                              label: '导出配置',
                              disabled: false,
                              run: () => {
                                setIncludePodTemplate(false);
                                setIncludeKubeConfig(false);
                                setExportingRuntime(runtime);
                              },
                            },
                            ...(runtime.clusterType === 'kubernetes' && runtime.deploymentMode === 'session'
                              ? [
                                  {
                                    label: 'Gateway 资源配置',
                                    disabled: false,
                                    run: () => {
                                      setGatewayConfig(runtime);
                                      setGatewayConfigRuntime(runtime);
                                    },
                                  },
                                  {
                                    label: '启动 Session',
                                    disabled: runtime.status !== 'STOPPED',
                                    run: () => {
                                      void onSession(runtime, 'start');
                                    },
                                  },
                                  {
                                    label: '停止 Session',
                                    disabled: runtime.status === 'STOPPED' || runtime.status === 'STOPPING',
                                    run: () => setPendingStopRuntime(runtime),
                                  },
                                  {
                                    label: '强制清理 Session 资源',
                                    disabled: runtime.status === 'RUNNING' || runtime.clusterScope === 'PLATFORM',
                                    run: () => setPendingForceCleanupRuntime(runtime),
                                  },
                                  ...(gatewayAction.visible && gatewayAction.primary === 'start'
                                    ? [
                                        {
                                          label: '启动 SQL Gateway',
                                          disabled: false,
                                          run: () => {
                                            void onGateway(runtime, 'start');
                                          },
                                        },
                                      ]
                                    : []),
                                  ...(gatewayAction.visible &&
                                  gatewayAction.primary === 'check' &&
                                  !canCheckGateway(runtime.gatewayAddress)
                                    ? [
                                        {
                                          label: '检查 Session 状态',
                                          disabled: checkingRuntimeId !== null,
                                          run: () => {
                                            void onCheck(runtime);
                                          },
                                        },
                                      ]
                                    : []),
                                  ...(gatewayAction.canStop
                                    ? [
                                        {
                                          label: '关闭 SQL Gateway',
                                          disabled: false,
                                          run: () => setPendingStopGateway(runtime),
                                        },
                                      ]
                                    : []),
                                  ...(gatewayAction.canFillMissing
                                    ? [
                                        {
                                          label: '补齐 Gateway 资源',
                                          disabled: false,
                                          run: () => {
                                            void onGateway(runtime, 'start');
                                          },
                                        },
                                      ]
                                    : []),
                                ]
                              : []),
                            ...(canCheckGateway(runtime.gatewayAddress)
                              ? [
                                  {
                                    label: '检查 SQL Gateway',
                                    disabled: checkingRuntimeId !== null,
                                    run: () => {
                                      void onCheckGateway(runtime);
                                    },
                                  },
                                ]
                              : []),
                            {
                              label: '删除运行时',
                              disabled: runtime.clusterScope === 'PLATFORM',
                              run: () => setPendingDeleteRuntime(runtime),
                            },
                          ].map((action) => (
                            <button
                              key={action.label}
                              type="button"
                              role="menuitem"
                              disabled={
                                !canManage ||
                                mutating ||
                                action.disabled ||
                                !runtime.id ||
                                (runtime.clusterScope === 'PLATFORM' &&
                                  !['查看运行日志', '检查 SQL Gateway', '导出配置', '查看引用作业'].includes(
                                    action.label,
                                  ))
                              }
                              className={cn(
                                'flex min-h-8 w-full items-center px-3 py-2 text-left text-xs font-semibold hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45',
                                action.label === '删除运行时' ? 'text-rose-600' : 'text-slate-600',
                              )}
                              onClick={(event) => {
                                event.stopPropagation();
                                setActionMenuId(null);
                                action.run();
                              }}
                            >
                              {action.label}
                            </button>
                          ))}
                        </FloatingMenu>
                      </div>
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">
                {runtimes.length === 0
                  ? '暂无 Flink 运行时，请添加真实运行时连接。'
                  : '没有匹配的 Flink 运行时'}
              </div>
            )}
          </div>
        </div>
        <TablePagination
          disabled={checkingRuntimeId !== null || mutating}
          end={Math.min(page * pageSize, total)}
          onPageChange={(nextPage) => {
            setSelectedId(null);
            setPage(nextPage);
          }}
          onPageSizeChange={(size) => {
            setSelectedId(null);
            setPage(1);
            setPageSize(size);
          }}
          page={Math.min(page, pageCount)}
          pageCount={pageCount}
          pageSize={pageSize}
          start={total === 0 ? 0 : (page - 1) * pageSize + 1}
          total={total}
        />
      </div>

      <FlinkRuntimeFormModal
        disabled={mutating}
        form={form}
        onFormChange={setForm}
        onOpenChange={setCreateOpen}
        onSubmit={handleCreate}
        open={createOpen}
        submitLabel="添加"
        title={importNotice ? '导入 Flink 运行时配置' : '添加 Flink 运行时'}
        notice={
          importNotice
            ? '配置已载入，尚未保存。请确认名称，并重新核对 kubeconfig、服务地址、Pod Template、PVC 和 Secret 引用；保存只创建运行时，不启动集群或导入作业。'
            : undefined
        }
      />
      <FlinkRuntimeFormModal
        disabled={mutating}
        form={form}
        onFormChange={setForm}
        onOpenChange={(open) => {
          if (!open) setEditingRuntime(null);
        }}
        onSubmit={handleUpdate}
        open={Boolean(editingRuntime)}
        submitLabel="保存"
        title={`编辑 ${editingRuntime?.clusterName ?? ''}`}
        notice={editingRuntime?.pendingRestart ? '该 Session 的资源或部署配置待重启。请先停止 Session 并等待资源清理完成，再启动以应用新配置。' : undefined}
      />
      <Modal
        title="SQL Gateway 资源配置"
        open={Boolean(gatewayConfigRuntime)}
        submitLabel="保存配置"
        description="仅保存 Gateway 资源，不重启 Session 或 Gateway。应用新配置时，请在更多菜单中关闭 Gateway，等待已停止后再启动；查询会话会中断，REST 作业不受影响。"
        onOpenChange={(open) => {
          if (!open) setGatewayConfigRuntime(null);
        }}
        submitDisabled={!canManage || mutating || Boolean(gatewayResourceError(gatewayConfig))}
        submitLoading={updateGatewayResources.isPending}
        onSubmit={async () => {
          if (!gatewayConfigRuntime?.id) return;
          const {
            gatewayCpuRequest,
            gatewayCpuLimit,
            gatewayMemoryRequestMiB,
            gatewayMemoryLimitMiB,
            gatewayHeapMiB,
          } = gatewayConfig;
          await updateGatewayResources.mutateAsync({
            id: gatewayConfigRuntime.id,
            data: {
              gatewayCpuRequest,
              gatewayCpuLimit,
              gatewayMemoryRequestMiB,
              gatewayMemoryLimitMiB,
              gatewayHeapMiB,
            },
          });
          toast.success('Gateway 资源配置已保存，关闭后重新启动 Gateway 生效；Session 不变');
          setGatewayConfigRuntime(null);
          await onCheck(gatewayConfigRuntime);
        }}
      >
        <GatewayResourceFields value={gatewayConfig} onChange={setGatewayConfig} />
      </Modal>
      <ConfirmModal
        confirmLabel="关闭 SQL Gateway"
        title="独立关闭 SQL Gateway？"
        description={`关闭「${pendingStopGateway?.clusterName ?? ''}」的 SQL Gateway 会断开其查询会话，中断预览及正在执行的查询。Session、JM/TM 保持运行，REST 提交不受影响；不会调用作业取消接口。正在提交作业时拒绝关闭，请先停止外部客户端继续提交。`}
        onClose={() => setPendingStopGateway(null)}
        onConfirm={() => {
          if (pendingStopGateway && !mutating)
            void onGateway(pendingStopGateway, 'stop').then((ok) => {
              if (ok) setPendingStopGateway(null);
            });
        }}
        open={Boolean(pendingStopGateway)}
      />
      <ConfirmModal
        confirmLabel="停止 Session"
        description={`停止「${pendingStopRuntime?.clusterName ?? ''}」将释放共享集群和 SQL Gateway 资源，并关闭 Gateway 查询会话。必须先停止其中所有作业；不会自动取消作业。`}
        onClose={() => setPendingStopRuntime(null)}
        onConfirm={() => {
          if (pendingStopRuntime && !mutating)
            void onSession(pendingStopRuntime, 'stop').then((ok) => {
              if (ok) setPendingStopRuntime(null);
            });
        }}
        open={Boolean(pendingStopRuntime)}
        title="停止 Kubernetes Session"
        tone="danger"
      />
      <ConfirmModal
        confirmLabel="强制清理资源"
        confirmDisabled={mutating}
        description={
          <>
            <p>
              将删除「{pendingForceCleanupRuntime?.clusterName ?? ''}」对应的 Kubernetes Session 和 SQL Gateway 资源，供重新启动时按已保存配置重建。
            </p>
            <p className="mt-2">
              此操作不会创建保存点；若仍有作业运行，会中断作业。外部检查点和对象存储数据不会删除。请先停止作业，并仅在普通停止失败或资源卡在清理状态时使用。
            </p>
          </>
        }
        loading={forceCleanupPending}
        onClose={() => setPendingForceCleanupRuntime(null)}
        onConfirm={() => {
          if (pendingForceCleanupRuntime && !mutating)
            void onForceCleanup(pendingForceCleanupRuntime).then((ok) => {
              if (ok) setPendingForceCleanupRuntime(null);
            });
        }}
        open={Boolean(pendingForceCleanupRuntime)}
        title="强制清理 Kubernetes Session"
        tone="danger"
      />
      {(pendingDeleteRuntime || referenceRuntime) && (
        <RuntimeReferencesModal
          key={`${(pendingDeleteRuntime || referenceRuntime)?.id}-${Boolean(pendingDeleteRuntime)}`}
          runtime={(pendingDeleteRuntime || referenceRuntime)!}
          deleting={Boolean(pendingDeleteRuntime)}
          busy={mutating}
          onClose={() => {
            setPendingDeleteRuntime(null);
            setReferenceRuntime(null);
          }}
          onDelete={handleDelete}
        />
      )}
      {logRuntime && (
        <FlinkRuntimeLogsModal
          key={logRuntime?.id}
          runtime={logRuntime}
          onOpenChange={(open) => {
            if (!open) setLogRuntime(null);
          }}
        />
      )}
      <Modal
        open={Boolean(exportingRuntime)}
        title="导出 Flink 运行时配置"
        submitLabel="下载 JSON"
        disabled={exporting}
        onOpenChange={(open) => {
          if (!open) setExportingRuntime(null);
        }}
        onSubmit={async () => {
          if (!exportingRuntime || !canManage || exportInFlight.current) return;
          exportInFlight.current = true;
          const tenantAtStart = getStoredTenantSlug();
          setExporting(true);
          try {
            const credentials =
              includeKubeConfig && exportingRuntime.id && exportingRuntime.clusterType === 'kubernetes'
                ? await exportFlinkRuntimeKubeConfig(exportingRuntime.id)
                : undefined;
            if (!exportMounted.current || getStoredTenantSlug() !== tenantAtStart) return;
            if (includeKubeConfig && !credentials?.kubeConfigRef?.trim()) {
              toast.info('此运行时未保存 Kube Config，导出文件不包含服务器默认凭据');
            }
            const contents = exportRuntime(exportingRuntime, includePodTemplate, credentials?.kubeConfigRef);
            const fileName = `rayflow-runtime-${(exportingRuntime.clusterName || 'config').replace(/[^\p{L}\p{N}._-]/gu, '_')}.json`;
            downloadBlob(new Blob([contents], { type: 'application/json;charset=utf-8' }), fileName);
            setExportingRuntime(null);
          } catch (error) {
            toast.error(getErrorMessage(error, '导出配置失败'));
          } finally {
            exportInFlight.current = false;
            if (exportMounted.current) setExporting(false);
          }
        }}
      >
        <div className="space-y-3 text-sm text-muted-foreground">
          <p>导出「{exportingRuntime?.clusterName}」的配置，不含运行状态、租户及 Kubernetes 自动发现地址。</p>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includePodTemplate}
              disabled={exporting}
              onChange={(event) => setIncludePodTemplate(event.target.checked)}
            />
            包含 Pod Template
          </label>
          {exportingRuntime?.clusterType === 'kubernetes' && exportingRuntime.clusterScope !== 'PLATFORM' && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={includeKubeConfig}
                disabled={exporting}
                onChange={(event) => setIncludeKubeConfig(event.target.checked)}
              />
              包含 Kube Config（可能含访问凭据）
            </label>
          )}
          {includeKubeConfig && (
            <p className="text-amber-700">
              将导出已保存的 Kube Config
              明文，请妥善保管。若保存的是文件路径，仅导出路径；未保存时不读取服务器默认凭据。
            </p>
          )}
          <p>
            Pod Template、描述、镜像及存储路径可能包含自定义敏感信息；请检查文件后再分享。目标环境需要另行准备
            PVC、Secret 和连接凭据。
          </p>
        </div>
      </Modal>
    </div>
  );
}
