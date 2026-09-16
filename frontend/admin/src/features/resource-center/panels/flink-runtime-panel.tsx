'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { yaml } from '@codemirror/lang-yaml';
import { EditorView } from '@codemirror/view';
import CodeMirror from '@uiw/react-codemirror';
import { Activity, ExternalLink, Pencil, MoreHorizontal, RefreshCw, Search, Waypoints } from 'lucide-react';
import {
  type FlinkRuntimeRequest,
  type FlinkRuntimeResponse,
  type FlinkRuntimeLogProcessResponse,
  getFlinkRuntimeLogContent,
  listFlinkRuntimeLogs,
  exportFlinkRuntimeKubeConfig,
  useCheckFlinkRuntime,
  useCheckFlinkGateway,
  useCreateFlinkRuntime,
  useDeleteFlinkRuntime,
  useUpdateFlinkRuntime,
  useStartFlinkSessionRuntime,
  useStopFlinkSessionRuntime,
  useStartFlinkSessionGateway,
  useStopFlinkSessionGateway,
  useUpdateFlinkGatewayResources,
  type GatewayResourceRequest,
} from '@/shared/api';
import { Badge, Button, ConfirmModal, Field, Modal, SelectField, Tooltip } from '@/components/ui';
import { TablePagination } from '@/components/data-display/table-shell';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { FloatingMenu } from '@/components/ui/floating-menu';
import { GatewayResourceFields } from '@/features/resource-center/components/gateway-resource-fields';
import { gatewayResourceError } from '@/features/resource-center/lib/gateway-resources';
import { gatewayActions, canCheckGateway } from '@/features/resource-center/lib/gateway-actions';
import { memoryInMiB, validMemoryMiB, validCpu } from '@/features/resource-center/lib/runtime-memory';
import { MemoryInput } from '@/features/resource-center/components/memory-input';
import { exportRuntime, importRuntime, runtimeFileLimit } from '@/features/resource-center/lib/runtime-transfer';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import {
  connectionStatusLabel,
  emptyFlinkRuntimeForm,
  extractVersionFromImageTag,
  formFromFlinkRuntime,
  normalizeFlinkRuntimeForm,
} from '@/features/resource-center/lib/resource-center-forms';
import { runtimeFlinkConfigError } from '../lib/runtime-flink-config';
import { RuntimeReferencesModal } from '../components/runtime-references-modal';
import { RuntimeFlinkConfigEditor } from '../components/runtime-flink-config-editor';
import { useRuntimeSettings } from '../hooks/use-runtime-settings';
import { useAuthStore } from '@/stores/auth-store';
import { useTenantStore } from '@/stores/tenant-store';
import { getStoredTenantSlug } from '@/shared/tenant/storage';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { codeMirrorChinesePhrases } from '@/components/ui/codemirror-localization';
import { floatingSearch } from '@/components/ui/codemirror-search';

function serviceExposureTypeLabel(value?: string) {
  const labels: Record<string, string> = {
    CLUSTER_IP: 'ClusterIP',
    NODE_PORT: 'NodePort',
    LOAD_BALANCER: 'LoadBalancer',
  };
  return value ? labels[value] ?? value : '-';
}

function runtimeAddressLabel(runtime: FlinkRuntimeResponse) {
  if (runtime.clusterType === 'kubernetes' && runtime.deploymentMode === 'session' && runtime.address) return runtime.address;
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

const yamlEditorTheme = EditorView.theme({
  '&': {
    fontSize: '12px',
  },
  '.cm-editor': {
    height: '100%',
  },
  '.cm-scroller': {
    fontFamily: 'var(--font-mono), ui-monospace, SFMono-Regular, Menlo, monospace',
    lineHeight: '1.55',
  },
  '.cm-content': {
    padding: '10px 0',
  },
  '.cm-line': {
    padding: '0 12px',
  },
});

const k8sPodTemplateExample = `apiVersion: v1
kind: Pod
metadata:
  name: pod-template
spec:
  containers:
    - name: flink-main-container`;

function trimLeadingBlankLines(value: string) {
  return value.replace(/^(?:[ \t]*\r?\n)+/, '');
}

export function FlinkRuntimePanel() {
  const hasToken = useAuthStore((state) => state.authenticated);
  const user = useAuthStore((state) => state.user);
  const selectedTenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const tenantOptions = useTenantStore((state) => state.tenantOptions);
  const selectedTenant = tenantOptions.find((tenant) => tenant.tenantSlug === selectedTenantSlug) ?? tenantOptions[0];
  const canManage = user?.role === 'SUPER_ADMIN' || selectedTenant?.tenantRole === 'ADMIN';
  const runtimeSettings = useRuntimeSettings(hasToken);
  const checkFlinkRuntime = useCheckFlinkRuntime();
  const checkFlinkGateway = useCheckFlinkGateway();
  const createFlinkRuntime = useCreateFlinkRuntime();
  const updateFlinkRuntime = useUpdateFlinkRuntime();
  const deleteFlinkRuntime = useDeleteFlinkRuntime();
  const startSession = useStartFlinkSessionRuntime();
  const stopSession = useStopFlinkSessionRuntime();
  const startGateway = useStartFlinkSessionGateway();
  const stopGateway = useStopFlinkSessionGateway();
  const runtimes = useMemo(() => runtimeSettings.runtimes.data?.list ?? [], [runtimeSettings.runtimes.data]);
  const [checkingRuntimeId, setCheckingRuntimeId] = useState<number | null>(null);
  const mutating = createFlinkRuntime.isPending || updateFlinkRuntime.isPending || deleteFlinkRuntime.isPending || startSession.isPending || stopSession.isPending || startGateway.isPending || stopGateway.isPending;
  const initialLoading = hasToken && !runtimeSettings.runtimes.data && (runtimeSettings.runtimes.isLoading || runtimeSettings.runtimes.isFetching);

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
          toast.success(`K8s 配置「${cluster.clusterName}」检测通过，Namespace ${cluster.namespaceName ?? '-'} 可达`);
        } else {
          const gatewayMessage = result.gatewayStatus === 'RUNNING'
            ? '，SQL Gateway 正常'
            : result.gatewayStatus === 'UNREACHABLE'
              ? '，SQL Gateway 不可用'
              : '';
          toast.success(`连接「${cluster.clusterName}」检测通过，Flink ${result.flinkVersion ?? '2.x'}${gatewayMessage}`);
          if (result.failureReason) toast.warning(result.failureReason);
        }
        return;
      }
      if (isK8sApp) {
        toast.error(result.failureReason || `K8s 配置「${cluster.clusterName}」不可用`);
        return;
      }
      toast.error(result.failureReason || (result.flinkVersion
        ? `连接「${cluster.clusterName}」不可用，当前版本 ${result.flinkVersion}；RayFlow 仅支持 Flink 2.x`
        : `连接「${cluster.clusterName}」不可用，请检查 REST 地址`));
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
      toast.success(`Flink 运行时「${data.clusterName}」已更新`);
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
      if (result.clusterStatus === 'UNREACHABLE') toast.error(result.failureReason || 'Session 状态不可用，请检查连接');
      else if (result.clusterStatus === 'RUNNING' && result.failureReason) toast.warning(result.failureReason);
      else toast.success(action === 'start' ? 'Session 启动请求已处理' : 'Session 停止请求已处理');
      return true;
    } catch (error) {
      await runtimeSettings.runtimes.refetch();
      toast.error(getErrorMessage(error, 'Session 操作失败'));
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
      else toast.success(action === 'start' ? 'SQL Gateway 启动请求已处理' : 'SQL Gateway 关闭请求已处理，Session 保持运行');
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
    const pending = runtimes.filter((runtime) => runtime.clusterType === 'kubernetes' && runtime.deploymentMode === 'session'
      && (['STARTING', 'STOPPING', 'UNREACHABLE'].includes(runtime.status ?? '')
        || (runtime.status === 'RUNNING' && ['STARTING', 'STOPPING', 'UNREACHABLE'].includes(runtime.gatewayStatus ?? ''))));
    if (!canManage || pending.length === 0) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        for (const runtime of pending) {
          if (cancelled) return;
          if (runtime.id) {
            try { await checkSessionStatus({ id: runtime.id }); }
            catch { /* One unavailable runtime must not starve the others. */ }
          }
        }
        if (!cancelled) await refetchRuntimes();
      } catch { /* Keep the last state and retry; manual check exposes diagnostics. */ }
      if (!cancelled) timer = setTimeout(() => void poll(), 10000);
    }
    timer = setTimeout(() => void poll(), 5000);
    return () => { cancelled = true; clearTimeout(timer); };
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
      onGateway={handleGateway}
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
  onGateway,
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
  onGateway: (runtime: FlinkRuntimeResponse, action: 'start' | 'stop') => Promise<boolean>;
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
    return () => { exportMounted.current = false; };
  }, []);
  const [editingRuntime, setEditingRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [referenceRuntime, setReferenceRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [pendingDeleteRuntime, setPendingDeleteRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [pendingStopRuntime, setPendingStopRuntime] = useState<FlinkRuntimeResponse | null>(null);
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
      [runtime.clusterName, runtime.description, runtime.clusterType, runtime.deploymentMode, runtime.address, runtime.gatewayAddress, runtime.serviceExposureType, runtime.flinkVersion, runtime.jarBaseline, runtime.status]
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
  const selectedRuntime = paginatedRuntimes.find((runtime) => runtime.id === selectedId) ?? paginatedRuntimes[0];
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
    if (runtimes.some(runtime => runtime.clusterName?.trim() === form.clusterName.trim())) { toast.error('运行时名称已存在，请修改名称'); return; }
    if (form.clusterType === 'kubernetes' && form.deploymentMode === 'session' && form.gatewayAutoStart !== false && gatewayResourceError(form)) { toast.error(gatewayResourceError(form)); return; }
    if (!await onCreate(normalizeFlinkRuntimeForm(form))) return;
    setCreateOpen(false);
    setSelectedId(null);
    setForm(emptyFlinkRuntimeForm);
  }

  async function handleUpdate() {
    if (form.clusterType === 'kubernetes' && form.deploymentMode === 'session' && form.gatewayAutoStart !== false && gatewayResourceError(form)) { toast.error(gatewayResourceError(form)); return; }
    if (!editingRuntime) return;
    if (!await onUpdate(editingRuntime, normalizeFlinkRuntimeForm(form, editingRuntime))) return;
    setEditingRuntime(null);
    setForm(emptyFlinkRuntimeForm);
  }

  async function handleDelete() {
    if (!pendingDeleteRuntime) return false;
    if (!await onDelete(pendingDeleteRuntime)) return false;
    if (selectedId === pendingDeleteRuntime.id) {
      setSelectedId(null);
    }
    setPendingDeleteRuntime(null);
    return true;
  }

  return (
    initialLoading ? <ResourcePanelSkeleton /> :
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
            <input ref={importFileRef} type="file" accept=".json,application/json" className="hidden" aria-label="导入 Flink 运行时配置"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file || !canManage || mutating) return;
                try {
                  if (file.size > runtimeFileLimit) throw new Error('配置文件不能超过 1 MiB');
                  const imported = importRuntime(await file.text(), runtimes.map(runtime => runtime.clusterName ?? ''));
                  setForm({ ...emptyFlinkRuntimeForm, ...imported });
                  setImportNotice(true);
                  setCreateOpen(true);
                } catch (error) { toast.error(getErrorMessage(error, '导入配置失败')); }
              }} />
            <Button size="sm" disabled={!canManage || mutating} onClick={() => importFileRef.current?.click()}>导入配置</Button>
            <Button size="sm" variant="primary" disabled={!canManage || mutating} onClick={openCreate}>添加 Flink 运行时</Button>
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
                        {runtime.clusterName}
                        {runtime.clusterScope === 'PLATFORM' ? <Badge tone="info" className="ml-2 shrink-0 text-[10px]">系统</Badge> : null}
                      </div>
                      {runtime.description?.trim() ? (
                        <Tooltip asChild content={runtime.description} tooltipClassName="max-w-[min(24rem,calc(100vw-2rem))] whitespace-pre-wrap break-words">
                          <p className="mt-1 truncate text-xs text-muted-foreground">{runtime.description}</p>
                        </Tooltip>
                      ) : null}
                    </div>
                    <span className="min-w-0 break-words text-slate-600">{runtimeDeploymentLabel(runtime)}</span>
                    <span className="min-w-0 break-all text-slate-600">{runtimeAddressLabel(runtime)}</span>
                    <div className="min-w-0 break-all text-slate-600">
                      <div>{runtime.gatewayAddress ?? '-'}</div>
                    </div>
                    <span className="min-w-0 break-words text-slate-600">{runtime.flinkVersion ?? '-'}</span>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(runtime.status)} /></span>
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
                        <ResourceActionButton label="更多操作" aria-haspopup="menu" aria-expanded={actionMenuId === runtime.id}
                          onClick={(event) => { actionMenuTriggerRef.current = event.currentTarget; setActionMenuId(actionMenuId === runtime.id ? null : runtime.id ?? null); }}>
                          <MoreHorizontal className="h-3.5 w-3.5" />
                        </ResourceActionButton>
                        <FloatingMenu align="end" width={224} open={actionMenuId === runtime.id} triggerRef={actionMenuTriggerRef}
                          onClose={() => setActionMenuId(null)} className="overflow-y-auto py-1 text-left" role="menu">
                          {[
                            ...(supportsRuntimeLogs(runtime) ? [{ label: '查看运行日志', disabled: false, run: () => setLogRuntime(runtime) }] : []),
                            { label: '查看引用作业', disabled: false, run: () => setReferenceRuntime(runtime) },
                            { label: '导出配置', disabled: false, run: () => { setIncludePodTemplate(false); setIncludeKubeConfig(false); setExportingRuntime(runtime); } },
                            ...(runtime.clusterType === 'kubernetes' && runtime.deploymentMode === 'session' ? [
                              { label: 'Gateway 资源配置', disabled: false, run: () => { setGatewayConfig(runtime); setGatewayConfigRuntime(runtime); } },
                              { label: '启动 Session', disabled: runtime.status !== 'STOPPED', run: () => { void onSession(runtime, 'start'); } },
                              { label: '停止 Session', disabled: runtime.status === 'STOPPED' || runtime.status === 'STOPPING', run: () => setPendingStopRuntime(runtime) },
                              ...(gatewayAction.visible && gatewayAction.primary === 'start' ? [{ label: '启动 SQL Gateway', disabled: false, run: () => { void onGateway(runtime, 'start'); } }] : []),
                              ...(gatewayAction.visible && gatewayAction.primary === 'check' && !canCheckGateway(runtime.gatewayAddress) ? [{ label: '检查 Session 状态', disabled: checkingRuntimeId !== null, run: () => { void onCheck(runtime); } }] : []),
                              ...(gatewayAction.canStop ? [{ label: '关闭 SQL Gateway', disabled: false, run: () => setPendingStopGateway(runtime) }] : []),
                              ...(gatewayAction.canFillMissing ? [{ label: '补齐 Gateway 资源', disabled: false, run: () => { void onGateway(runtime, 'start'); } }] : []),
                            ] : []),
                            ...(canCheckGateway(runtime.gatewayAddress) ? [{ label: '检查 SQL Gateway', disabled: checkingRuntimeId !== null, run: () => { void onCheckGateway(runtime); } }] : []),
                            { label: '删除运行时', disabled: runtime.clusterScope === 'PLATFORM', run: () => setPendingDeleteRuntime(runtime) },
                          ].map((action) => (
                            <button key={action.label} type="button" role="menuitem"
                              disabled={!canManage || mutating || action.disabled || !runtime.id
                                || (runtime.clusterScope === 'PLATFORM' && !['查看运行日志', '检查 SQL Gateway', '导出配置', '查看引用作业'].includes(action.label))}
                              className={cn('flex min-h-8 w-full items-center px-3 py-2 text-left text-xs font-semibold hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45', action.label === '删除运行时' ? 'text-rose-600' : 'text-slate-600')}
                              onClick={(event) => { event.stopPropagation(); setActionMenuId(null); action.run(); }}>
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
                {runtimes.length === 0 ? '暂无 Flink 运行时，请添加真实运行时连接。' : '没有匹配的 Flink 运行时'}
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
        notice={importNotice ? '配置已载入，尚未保存。请确认名称，并重新核对 kubeconfig、服务地址、Pod Template、PVC 和 Secret 引用；保存只创建运行时，不启动集群或导入作业。' : undefined}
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
      />
      <Modal title="SQL Gateway 资源配置" open={Boolean(gatewayConfigRuntime)} submitLabel="保存配置"
        description="仅保存 Gateway 资源，不重启 Session 或 Gateway。应用新配置时，请在更多菜单中关闭 Gateway，等待已停止后再启动；查询会话会中断，REST 作业不受影响。"
        onOpenChange={(open) => { if (!open) setGatewayConfigRuntime(null); }}
        submitDisabled={!canManage || mutating || Boolean(gatewayResourceError(gatewayConfig))} submitLoading={updateGatewayResources.isPending}
        onSubmit={async () => {
          if (!gatewayConfigRuntime?.id) return;
          const { gatewayCpuRequest, gatewayCpuLimit, gatewayMemoryRequestMiB, gatewayMemoryLimitMiB, gatewayHeapMiB } = gatewayConfig;
          await updateGatewayResources.mutateAsync({ id: gatewayConfigRuntime.id, data: { gatewayCpuRequest, gatewayCpuLimit, gatewayMemoryRequestMiB, gatewayMemoryLimitMiB, gatewayHeapMiB } });
          toast.success('Gateway 资源配置已保存，关闭后重新启动 Gateway 生效；Session 不变');
          setGatewayConfigRuntime(null);
          await onCheck(gatewayConfigRuntime);
        }}>
        <GatewayResourceFields value={gatewayConfig} onChange={setGatewayConfig} />
      </Modal>
      <ConfirmModal
        confirmLabel="关闭 SQL Gateway"
        title="独立关闭 SQL Gateway？"
        description={`关闭「${pendingStopGateway?.clusterName ?? ''}」的 SQL Gateway 会断开其查询会话，中断预览及正在执行的查询。Session、JM/TM 保持运行，REST 提交不受影响；不会调用作业取消接口。正在提交作业时拒绝关闭，请先停止外部客户端继续提交。`}
        onClose={() => setPendingStopGateway(null)}
        onConfirm={() => { if (pendingStopGateway && !mutating) void onGateway(pendingStopGateway, 'stop').then((ok) => { if (ok) setPendingStopGateway(null); }); }}
        open={Boolean(pendingStopGateway)}
      />
      <ConfirmModal
        confirmLabel="停止 Session"
        description={`停止「${pendingStopRuntime?.clusterName ?? ''}」将释放共享集群和 SQL Gateway 资源，并关闭 Gateway 查询会话。必须先停止其中所有作业；不会自动取消作业。`}
        onClose={() => setPendingStopRuntime(null)}
        onConfirm={() => { if (pendingStopRuntime && !mutating) void onSession(pendingStopRuntime, 'stop').then((ok) => { if (ok) setPendingStopRuntime(null); }); }}
        open={Boolean(pendingStopRuntime)}
        title="停止 Kubernetes Session"
        tone="danger"
      />
      {(pendingDeleteRuntime || referenceRuntime) && (
        <RuntimeReferencesModal key={`${(pendingDeleteRuntime || referenceRuntime)?.id}-${Boolean(pendingDeleteRuntime)}`}
          runtime={(pendingDeleteRuntime || referenceRuntime)!} deleting={Boolean(pendingDeleteRuntime)} busy={mutating}
          onClose={() => { setPendingDeleteRuntime(null); setReferenceRuntime(null); }} onDelete={handleDelete} />
      )}
      <FlinkRuntimeLogsModal runtime={logRuntime} onOpenChange={(open) => {
        if (!open) setLogRuntime(null);
      }} />
      <Modal open={Boolean(exportingRuntime)} title="导出 Flink 运行时配置" submitLabel="下载 JSON" disabled={exporting}
        onOpenChange={(open) => { if (!open) setExportingRuntime(null); }}
        onSubmit={async () => {
          if (!exportingRuntime || !canManage || exportInFlight.current) return;
          exportInFlight.current = true;
          const tenantAtStart = getStoredTenantSlug();
          setExporting(true);
          try {
            const credentials = includeKubeConfig && exportingRuntime.id && exportingRuntime.clusterType === 'kubernetes'
              ? await exportFlinkRuntimeKubeConfig(exportingRuntime.id) : undefined;
            if (!exportMounted.current || getStoredTenantSlug() !== tenantAtStart) return;
            if (includeKubeConfig && !credentials?.kubeConfigRef?.trim()) {
              toast.info('此运行时未保存 Kube Config，导出文件不包含服务器默认凭据');
            }
            const contents = exportRuntime(exportingRuntime, includePodTemplate, credentials?.kubeConfigRef);
            const url = URL.createObjectURL(new Blob([contents], { type: 'application/json;charset=utf-8' }));
            const link = document.createElement('a');
            link.href = url;
            link.download = `rayflow-runtime-${(exportingRuntime.clusterName || 'config').replace(/[^\p{L}\p{N}._-]/gu, '_')}.json`;
            document.body.appendChild(link); link.click(); link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            setExportingRuntime(null);
          } catch (error) { toast.error(getErrorMessage(error, '导出配置失败')); }
          finally {
            exportInFlight.current = false;
            if (exportMounted.current) setExporting(false);
          }
        }}>
        <div className="space-y-3 text-sm text-muted-foreground">
          <p>导出「{exportingRuntime?.clusterName}」的配置，不含运行状态、租户及 Kubernetes 自动发现地址。</p>
          <label className="flex items-center gap-2"><input type="checkbox" checked={includePodTemplate} disabled={exporting} onChange={(event) => setIncludePodTemplate(event.target.checked)} />包含 Pod Template</label>
          {exportingRuntime?.clusterType === 'kubernetes' && exportingRuntime.clusterScope !== 'PLATFORM' && (
            <label className="flex items-center gap-2"><input type="checkbox" checked={includeKubeConfig} disabled={exporting}
              onChange={(event) => setIncludeKubeConfig(event.target.checked)} />包含 Kube Config（可能含访问凭据）</label>
          )}
          {includeKubeConfig && <p className="text-amber-700">将导出已保存的 Kube Config 明文，请妥善保管。若保存的是文件路径，仅导出路径；未保存时不读取服务器默认凭据。</p>}
          <p>Pod Template、描述、镜像及存储路径可能包含自定义敏感信息；请检查文件后再分享。目标环境需要另行准备 PVC、Secret 和连接凭据。</p>
        </div>
      </Modal>
    </div>
  );
}

function formatLogSize(size?: number) {
  if (size === undefined || size === null) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function compactLogFileName(name?: string) {
  if (!name) return '-';
  if (name.length <= 64) return name;
  return `${name.slice(0, 34)}…${name.slice(-25)}`;
}

function preferredLogFile(process: FlinkRuntimeLogProcessResponse) {
  const processHint = process.processType === 'JOB_MANAGER' ? 'standalonesession' : 'taskexecutor';
  const files = process.files ?? [];
  return files.find((file) => file.name?.includes(processHint) && file.name.endsWith('.log'))
    ?? files.find((file) => file.name?.endsWith('.log'))
    ?? files[0];
}

function FlinkRuntimeLogsModal({
  runtime,
  onOpenChange,
}: {
  runtime: FlinkRuntimeResponse | null;
  onOpenChange: (open: boolean) => void;
}) {
  const [processes, setProcesses] = useState<FlinkRuntimeLogProcessResponse[]>([]);
  const [processKey, setProcessKey] = useState('');
  const [fileName, setFileName] = useState('');
  const [content, setContent] = useState('');
  const [truncated, setTruncated] = useState(false);
  const [query, setQuery] = useState('');
  const [loadingList, setLoadingList] = useState(false);
  const [loadingContent, setLoadingContent] = useState(false);
  const listRequestId = useRef(0);
  const contentRequestId = useRef(0);

  const selectedProcess = processes.find((process) => `${process.processType}:${process.processId}` === processKey);
  const matchCount = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return 0;
    return content.toLowerCase().split(needle).length - 1;
  }, [content, query]);
  const visibleContent = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return content;
    return content
      .split('\n')
      .map((line, index) => ({ line, lineNumber: index + 1 }))
      .filter(({ line }) => line.toLowerCase().includes(needle))
      .map(({ line, lineNumber }) => `${lineNumber}: ${line}`)
      .join('\n');
  }, [content, query]);

  const loadList = useCallback(async () => {
    if (!runtime?.id) return;
    const requestId = ++listRequestId.current;
    setLoadingList(true);
    try {
      const result = await listFlinkRuntimeLogs(runtime.id);
      if (requestId !== listRequestId.current) return;
      const nextProcesses = result.processes ?? [];
      setProcesses(nextProcesses);
      const firstProcess = nextProcesses[0];
      if (!firstProcess) {
        setProcessKey('');
        setFileName('');
        setContent('');
        return;
      }
      const currentProcess = nextProcesses.find((process) => `${process.processType}:${process.processId}` === processKey) ?? firstProcess;
      setProcessKey(`${currentProcess.processType}:${currentProcess.processId}`);
      const nextFile = currentProcess.files?.find((file) => file.name === fileName)
        ?? preferredLogFile(currentProcess);
      setFileName(nextFile?.name ?? '');
    } catch (error) {
      if (requestId !== listRequestId.current) return;
      toast.error(getErrorMessage(error, '读取 Flink 运行日志列表失败'));
    } finally {
      if (requestId === listRequestId.current) setLoadingList(false);
    }
  }, [fileName, processKey, runtime]);

  useEffect(() => {
    if (!runtime?.id) return;
    listRequestId.current += 1;
    contentRequestId.current += 1;
    // Reset modal-local state before loading the newly selected runtime.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProcesses([]);
    setProcessKey('');
    setFileName('');
    setContent('');
    setQuery('');
    void loadList();
    // Opening another runtime is the only automatic refresh trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime?.id]);

  const loadContent = useCallback(async () => {
    if (!runtime?.id || !selectedProcess || !fileName) return;
    const requestId = ++contentRequestId.current;
    setLoadingContent(true);
    try {
      const result = await getFlinkRuntimeLogContent(
        runtime.id,
        {
          processType: selectedProcess.processType ?? '',
          processId: selectedProcess.processId,
          fileName,
        },
      );
      if (requestId !== contentRequestId.current) return;
      setContent(result.content ?? '');
      setTruncated(Boolean(result.truncated));
    } catch (error) {
      if (requestId !== contentRequestId.current) return;
      setContent('');
      toast.error(getErrorMessage(error, '读取 Flink 运行日志失败'));
    } finally {
      if (requestId === contentRequestId.current) setLoadingContent(false);
    }
  }, [fileName, runtime, selectedProcess]);

  useEffect(() => {
    // Loading state is intentionally owned by the async request started here.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadContent();
  }, [loadContent]);

  function selectProcess(value: string) {
    setProcessKey(value);
    const process = processes.find((item) => `${item.processType}:${item.processId}` === value);
    const nextFile = process ? preferredLogFile(process) : undefined;
    setFileName(nextFile?.name ?? '');
  }

  return (
    <Modal
      open={Boolean(runtime)}
      onOpenChange={onOpenChange}
      size="fullscreen"
      showSubmit={false}
      cancelLabel="关闭"
      title={`运行日志 · ${runtime?.clusterName ?? ''}`}
      description="直接读取 Session 集群 Flink REST 提供的 JobManager / TaskManager 日志文件。"
    >
      <div className="flex h-full min-h-[65vh] flex-col gap-3">
        <div className="grid gap-3">
          <div className="grid gap-3 md:grid-cols-[minmax(16rem,0.8fr)_minmax(20rem,1.2fr)]">
            <label className="grid min-w-0 gap-1 text-xs font-bold text-slate-600">
              进程
              <select className="h-9 min-w-0 rounded-lg border border-border bg-white px-3 text-sm font-medium" value={processKey} onChange={(event) => selectProcess(event.target.value)}>
                {processes.map((process) => (
                  <option key={`${process.processType}:${process.processId}`} value={`${process.processType}:${process.processId}`}>{process.displayName}</option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-bold text-slate-600">
              日志文件
              <Tooltip asChild content={fileName}>
                <select
                  className="h-9 w-full min-w-0 max-w-full truncate rounded-lg border border-border bg-white px-3 text-sm font-medium"
                  value={fileName}
                  onChange={(event) => setFileName(event.target.value)}
                >
                  {(selectedProcess?.files ?? []).map((file) => (
                    <option key={file.name} value={file.name}>
                      {compactLogFileName(file.name)}{file.size !== undefined ? ` · ${formatLogSize(file.size)}` : ''}
                    </option>
                  ))}
                </select>
              </Tooltip>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-64 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索日志内容" />
            </div>
            {['Classpath:', 'ERROR', 'Exception'].map((keyword) => (
              <Button key={keyword} size="sm" className="h-9" onClick={() => setQuery(keyword)}>{keyword}</Button>
            ))}
            <Button size="sm" className="h-9" disabled={loadingList || loadingContent} onClick={() => void loadList()}>
              <RefreshCw className={cn('mr-1.5 h-3.5 w-3.5', (loadingList || loadingContent) && 'animate-spin')} />刷新
            </Button>
          </div>
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className={selectedProcess?.error ? 'font-bold text-amber-700' : undefined}>
            {selectedProcess?.error ?? (query.trim() ? `匹配 ${matchCount} 处，当前显示匹配行及原始行号` : '选择日志文件后显示完整内容')}
          </span>
          {truncated ? <span className="font-bold text-amber-700">日志超过 10 MB，页面仅显示前 10 MB</span> : null}
        </div>
        <pre className="min-h-0 flex-1 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-xs leading-5 text-slate-100 selection:bg-amber-400/40">
          {loadingList || loadingContent ? '正在读取日志…' : visibleContent || (query.trim() ? '没有匹配的日志内容' : '暂无日志内容')}
        </pre>
      </div>
    </Modal>
  );
}


function FlinkRuntimeFormModal({
  notice,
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
  form: FlinkRuntimeRequest;
  onFormChange: (form: FlinkRuntimeRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
  notice?: string;
}) {
  const isKubernetes = form.clusterType === 'kubernetes';
  const [invalidAdvancedDraft, setInvalidAdvancedDraft] = useState(false);
  const advancedConfigError = isKubernetes ? runtimeFlinkConfigError(form.flinkConfig) : undefined;
  const invalidCpu = isKubernetes && (!validCpu(form.defaultJobManagerCpu) || !validCpu(form.defaultTaskManagerCpu));
  const invalidMaxTms = isKubernetes && form.deploymentMode === 'session' && form.maxTaskManagers != null
    && (!Number.isInteger(form.maxTaskManagers) || form.maxTaskManagers < 1 || form.maxTaskManagers > 1024
      || !Number.isInteger(form.defaultTaskSlots ?? 1) || (form.defaultTaskSlots ?? 1) < 1 || (form.defaultTaskSlots ?? 1) > 1024);
  const canSubmit = Boolean(
    form.clusterName.trim() &&
    (isKubernetes ? form.namespaceName?.trim() && form.image?.trim() : form.address?.trim() && form.gatewayAddress?.trim()),
  );
  const [k8sConfigTab, setK8sConfigTab] = useState<'kubeConfig' | 'podTemplate'>('kubeConfig');
  return (
    <Modal
      size="xl"
      disabled={disabled}
      submitDisabled={disabled || (isKubernetes && invalidAdvancedDraft) || Boolean(advancedConfigError) || !canSubmit || invalidCpu || invalidMaxTms || (isKubernetes && (!validMemoryMiB(memoryInMiB(form.defaultJobManagerMemory)) || !validMemoryMiB(memoryInMiB(form.defaultTaskManagerMemory))))}
      onOpenChange={onOpenChange}
      open={open}
      submitLabel={submitLabel}
      title={title}
      onSubmit={onSubmit}
    >
      <div className="grid gap-4 md:grid-cols-2">
        {notice ? <p className="md:col-span-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">{notice}</p> : null}
        {invalidCpu ? <p role="alert" className="md:col-span-2 text-xs text-rose-600">JM / TM CPU 必须在 0.001～1024 核之间，最多 3 位小数</p> : null}
        {isKubernetes && form.deploymentMode === 'session' ? (
          <div className="md:col-span-2 border-b border-border-subtle pb-3">
            <h3 className="text-sm font-semibold text-slate-900">Session 基础配置</h3>
            <p className="mt-1 text-xs text-muted-foreground">配置共享 Flink 集群。REST 提交不需要 SQL Gateway，可选 Gateway 配置位于下方独立区域。</p>
          </div>
        ) : null}
        <Field label="名称" value={form.clusterName} onChange={(event) => onFormChange({ ...form, clusterName: event.target.value })} placeholder="flink-dev" required error={open && !form.clusterName.trim() ? '请输入运行时名称' : undefined} />
        <SelectField
          label="部署模式"
          value={isKubernetes ? `kubernetes-${form.deploymentMode ?? 'application'}` : 'standalone'}
          onValueChange={(selection) => {
            const value = selection === 'standalone' ? 'standalone' : 'kubernetes';
            const deploymentMode = selection === 'kubernetes-application' ? 'application' : 'session';
            onFormChange({
            ...form,
            address: value === 'kubernetes' ? '' : form.address,
            clusterType: value,
            deploymentMode,
            gatewayAddress: value === 'kubernetes' ? '' : form.gatewayAddress,
            jarBaseline: value === 'kubernetes' ? 'UNKNOWN' : (form.jarBaseline === 'UNKNOWN' ? 'RUNTIME_MANAGED' : form.jarBaseline),
            checkpointDir: value === 'kubernetes' ? form.checkpointDir : undefined,
            savepointDir: value === 'kubernetes' ? form.savepointDir : undefined,
            serviceExposureType: value === 'kubernetes' ? (deploymentMode === 'session' ? 'NODE_PORT' : 'CLUSTER_IP') : undefined,
          }); }}
          options={[
            { label: 'Standalone Session', value: 'standalone' },
            { label: 'Kubernetes Application', value: 'kubernetes-application' },
            { label: 'Kubernetes Session', value: 'kubernetes-session' },
          ]}
          required
        />
        <div className="md:col-span-2">
          <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="Flink 运行时说明" />
        </div>
        {isKubernetes && form.deploymentMode === 'session' ? (
          <div className="md:col-span-2">
            <SelectField label="Session 依赖处理方式" value={form.jarBaseline ?? 'UNKNOWN'} onValueChange={(value) => onFormChange({ ...form, jarBaseline: value })} options={[
              { label: '作业级：随作业提交依赖', value: 'UNKNOWN' },
              { label: '运行时级：镜像已提供全部作业依赖', value: 'RUNTIME_MANAGED' },
            ]} />
          </div>
        ) : null}
        {!isKubernetes ? (
          <>
            <Field label="REST 地址" value={form.address ?? ''} onChange={(event) => onFormChange({ ...form, address: event.target.value })} placeholder="http://flink-jobmanager:8081" required error={open && !form.address?.trim() ? '请输入 REST 地址' : undefined} />
            <Field label="SQL Gateway" value={form.gatewayAddress ?? ''} onChange={(event) => onFormChange({ ...form, gatewayAddress: event.target.value })} placeholder="http://flink-sql-gateway:8083" required error={open && !form.gatewayAddress?.trim() ? '请输入 SQL Gateway 地址' : undefined} />
            <div className="md:col-span-2">
              <SelectField
                label="Standalone 依赖处理方式"
                value={form.jarBaseline ?? 'UNKNOWN'}
                onValueChange={(value) => onFormChange({ ...form, jarBaseline: value })}
                options={[
                  { label: '运行时级：Standalone 已提供作业依赖', value: 'RUNTIME_MANAGED' },
                  { label: '作业级：随作业提交依赖', value: 'UNKNOWN' },
                ]}
              />
              <div className="mt-2 space-y-3 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-3 text-[11px] leading-5 text-sky-950">
                <div>
                  <div className="font-bold">如何选择</div>
                  <div>Standalone 运行时已提供 Paimon、Paimon Action、CDC、Kafka、数据库驱动和作业需要的公共依赖：选择“运行时级”。尚未安装或不确定：选择“作业级”。</div>
                  <div className="text-sky-800">该字段只记录安装状态，不会复制文件。</div>
                </div>

                {form.jarBaseline === 'RUNTIME_MANAGED' ? (
                  <div className="border-t border-sky-200 pt-2">
                    <div className="font-bold">1. 运行时自行处理依赖</div>
                    <div>确认 Paimon、Paimon Action、CDC、Kafka、数据库驱动，以及需要全局提供的 UDF 或业务 SDK 已在 SQL Gateway（如独立部署）、JM 和全部 TM 上可用。</div>
                  </div>
                ) : (
                  <div className="border-t border-sky-200 pt-2">
                    <div className="font-bold">1. 作业随提交依赖</div>
                    <div>RayFlow 会按作业中选择的“附加 JAR 依赖”随作业提交；适合未统一安装 Standalone 全局依赖，或暂不确定运行时依赖状态的场景。</div>
                  </div>
                )}

                <div className="border-t border-sky-200 pt-2">
                  <div className="font-bold">2. 启用 S3 Plugin（使用 S3 时）</div>
                  <div>Flink 将未启用的可选组件放在 <code>&lt;FLINK_HOME&gt;/opt/</code>。统一在每台节点创建插件目录，并把 S3 Plugin 链接进去：</div>
                  <code className="mt-1 block break-all rounded bg-white/70 px-2 py-1">rm -rf &lt;FLINK_HOME&gt;/plugins/s3-fs-hadoop &amp;&amp; mkdir -p &lt;FLINK_HOME&gt;/plugins/s3-fs-hadoop &amp;&amp; ln -sf &lt;FLINK_HOME&gt;/opt/flink-s3-fs-hadoop-*.jar &lt;FLINK_HOME&gt;/plugins/s3-fs-hadoop/</code>
                </div>

                <div className="border-t border-sky-200 pt-2 text-sky-800">最后重建 Docker 容器，或重启裸机上的 SQL Gateway、JM 和全部 TM。作业专属 UDF、业务 SDK 和未纳入运行时级目录的其他依赖仍按作业选择。</div>
                <div className="border-t border-sky-200 pt-2 text-sky-800">Checkpoint / Savepoint 默认目录属于 Standalone 的 Flink 配置；请在 flink-conf.yaml 中配置并重启 JM、TM 和 SQL Gateway。</div>
              </div>
            </div>
          </>
        ) : (
          <SelectField
            label="K8S 服务对外类型"
            value={form.serviceExposureType ?? 'CLUSTER_IP'}
            onValueChange={(value) => onFormChange({ ...form, serviceExposureType: value })}
            options={[
              { label: 'ClusterIP', value: 'CLUSTER_IP' },
              { label: 'NodePort', value: 'NODE_PORT' },
              { label: 'LoadBalancer', value: 'LOAD_BALANCER' },
            ]}
            required
          />
        )}
        <Field label="默认并行度" type="number" value={form.defaultParallelism ? String(form.defaultParallelism) : ''} onChange={(event) => onFormChange({ ...form, defaultParallelism: Number(event.target.value) || undefined })} placeholder="1" />
        {isKubernetes ? (
          <>
            <Field label="Namespace" value={form.namespaceName ?? ''} onChange={(event) => onFormChange({ ...form, namespaceName: event.target.value })} placeholder="default" required error={open && !form.namespaceName?.trim() ? '请输入 Namespace' : undefined} />
            <Field label="ServiceAccount" value={form.serviceAccount ?? ''} onChange={(event) => onFormChange({ ...form, serviceAccount: event.target.value })} placeholder="flink" />
            <div>
              <Field label="镜像" value={form.image ?? ''} onChange={(event) => onFormChange({ ...form, image: event.target.value })} placeholder="flink:2.2.1" required error={open && !form.image?.trim() ? '请输入镜像' : undefined} />
              {(() => {
                const ver = extractVersionFromImageTag(form.image);
                return (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Flink 版本：<span className={ver ? 'font-medium text-slate-700' : 'italic'}>{ver ?? '无法从 tag 识别，将默认 2.2.1'}</span>
                  </p>
                );
              })()}
            </div>
            <SelectField
              label="拉取策略"
              value={form.imagePullPolicy ?? 'IfNotPresent'}
              onValueChange={(value) => onFormChange({ ...form, imagePullPolicy: value })}
              options={[
                { label: 'IfNotPresent', value: 'IfNotPresent' },
                { label: 'Always', value: 'Always' },
                { label: 'Never', value: 'Never' },
              ]}
            />
            <div className="md:col-span-2 rounded-xl border border-border-subtle bg-slate-50/70 p-3">
              <div className="mb-3">
                <div className="text-sm font-semibold text-slate-800">{form.deploymentMode === 'session' ? 'Session 计算资源 · JM / TM' : '默认资源规格'}</div>
                <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                  {form.deploymentMode === 'session' ? 'Kubernetes Session 的共享集群规格；作业只设置并行度，不覆盖 JM / TM 资源。' : 'Kubernetes Application 作业默认继承这里的规格；作业配置内可按需覆盖。'}
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-5">
                <Field label="JM CPU（核）" type="number" step="0.001" value={form.defaultJobManagerCpu ? String(form.defaultJobManagerCpu) : ''} onChange={(event) => onFormChange({ ...form, defaultJobManagerCpu: Number(event.target.value) || undefined })} placeholder="1" />
                <MemoryInput label="JM 内存" kind="quantity" value={form.defaultJobManagerMemory} onChange={(value) => onFormChange({ ...form, defaultJobManagerMemory: value })} />
                <Field label="TM CPU（核）" type="number" step="0.001" value={form.defaultTaskManagerCpu ? String(form.defaultTaskManagerCpu) : ''} onChange={(event) => onFormChange({ ...form, defaultTaskManagerCpu: Number(event.target.value) || undefined })} placeholder="1" />
                <MemoryInput label="TM 内存" kind="quantity" value={form.defaultTaskManagerMemory} onChange={(value) => onFormChange({ ...form, defaultTaskManagerMemory: value })} />
                <Field label="TM Slots" type="number" value={form.defaultTaskSlots ? String(form.defaultTaskSlots) : ''} onChange={(event) => onFormChange({ ...form, defaultTaskSlots: Number(event.target.value) || undefined })} placeholder="1" />
              </div>
              {form.deploymentMode === 'session' ? <div className="mt-3 space-y-2">
                <Field label="最大 TaskManager 数量" type="number" min="1" max="1024" step="1" placeholder="留空不限制"
                  value={form.maxTaskManagers ?? ''} onChange={(event) => onFormChange({ ...form, maxTaskManagers: event.target.value === '' ? null : Number(event.target.value) })} />
                {invalidMaxTms ? <p role="alert" className="text-xs text-rose-600">最大 TM 数量和每个 TM Slots 必须为 1～1024 的整数</p>
                  : form.maxTaskManagers != null ? <div className="space-y-1 text-xs text-muted-foreground">
                    <p>TM 总资源上限：{Number((form.maxTaskManagers * (form.defaultTaskManagerCpu ?? 1)).toFixed(3))} 核 / {validMemoryMiB(memoryInMiB(form.defaultTaskManagerMemory || '1024Mi')) ? Number(memoryInMiB(form.defaultTaskManagerMemory || '1024Mi')) * form.maxTaskManagers / 1024 : '—'} GiB（不含 JM、Gateway）</p>
                    <p>总任务槽上限：{form.maxTaskManagers * (form.defaultTaskSlots ?? 1)}（{form.maxTaskManagers} 个 TM × 每个 {form.defaultTaskSlots ?? 1} Slots）</p>
                  </div> : null}
                <p className="text-xs text-muted-foreground">限制此 Session 可启动的 TaskManager 数量。留空表示不限制，修改后重启 Session 生效。</p>
              </div> : null}
            </div>
            <div className="md:col-span-2">
              <RuntimeFlinkConfigEditor value={form.flinkConfig ?? '{}'}
                onChange={(flinkConfig) => onFormChange({ ...form, flinkConfig })}
                onValidationChange={setInvalidAdvancedDraft}
                description={<>
                  {form.deploymentMode === 'session' ? '共享 Session 启动时生效；修改前需停止 Session，保存后重新启动。' : '作为新部署 Application 作业的默认配置，作业同名配置优先；已有作业需重新部署。'}
                  JM/TM 总内存、CPU、Slots 和存储目录请使用对应字段。内存分项须与最终 JM 总内存匹配。请勿填写明文密码或密钥。
                </>} />
            </div>
            <div className="md:col-span-2">
              <h3 className="mb-3 text-sm font-semibold text-slate-800">状态存储</h3>
              <Field label="作业 Checkpoint 根路径" value={form.checkpointDir ?? ''} onChange={(event) => onFormChange({ ...form, checkpointDir: event.target.value })} placeholder="s3://rayflow-artifacts/checkpoints" />
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">{form.deploymentMode === 'session' ? 'Kubernetes Session 的共享 Checkpoint 默认根目录，请使用持久存储；不自动启用 HA。' : 'Kubernetes Application 作业会在该根路径下追加作业目录；作业级 flinkConfig 显式配置时优先使用作业配置。'}</p>
            </div>
            <div className="md:col-span-2">
              <Field label="作业 Savepoint 根路径" value={form.savepointDir ?? ''} onChange={(event) => onFormChange({ ...form, savepointDir: event.target.value })} placeholder="s3://rayflow-artifacts/savepoints" />
              <p className="mt-1 text-[11px] leading-5 text-muted-foreground">{form.deploymentMode === 'session' ? 'Kubernetes Session 的共享 Savepoint 默认目录；触发时可指定目标目录。' : 'Kubernetes Application 作业会在该根路径下追加作业目录；触发 Savepoint 时手动填写的目标目录仍会覆盖默认值。'}</p>
            </div>
            <div className="md:col-span-2">
              <h3 className="mb-3 text-sm font-semibold text-slate-800">Kubernetes 连接与 Pod 模板</h3>
              <div className="mb-2 flex rounded-lg border border-border bg-slate-50 p-0.5">
                {[
                  { label: 'Kube Config', value: 'kubeConfig' },
                  { label: 'Pod Template', value: 'podTemplate' },
                ].map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setK8sConfigTab(item.value as 'kubeConfig' | 'podTemplate')}
                    className={cn(
                      'h-8 rounded-md px-3 text-xs font-bold transition',
                      k8sConfigTab === item.value ? 'bg-white text-slate-900 shadow-sm' : 'text-muted-foreground hover:text-slate-700',
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              {k8sConfigTab === 'kubeConfig' ? (
                <label className="block">
                  <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Kube Config</span>
                  <CodeMirror
                    className="h-64 overflow-hidden rounded-lg border border-border bg-white text-xs outline-none transition focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/10"
                    value={form.kubeConfigRef ?? ''}
                    height="16rem"
                    basicSetup={{
                      bracketMatching: true,
                      closeBrackets: true,
                      foldGutter: true,
                      highlightActiveLine: true,
                      highlightActiveLineGutter: true,
                      lineNumbers: true,
                    }}
                    extensions={[codeMirrorChinesePhrases, floatingSearch, yaml(), yamlEditorTheme]}
                    placeholder="留空使用容器 /root/.kube/config；也可以填写 kubeconfig 路径或粘贴 kubeconfig 内容"
                    onChange={(value) => onFormChange({ ...form, kubeConfigRef: trimLeadingBlankLines(value) })}
                  />
                </label>
              ) : (
                <div className="block">
                  <div className="mb-1.5 flex items-center justify-between gap-3">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Kubernetes Pod 模板</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2 text-[11px]"
                      onClick={() => onFormChange({ ...form, podTemplate: k8sPodTemplateExample })}
                    >
                      生成模板
                    </Button>
                  </div>
                  <CodeMirror
                    className="h-64 overflow-hidden rounded-lg border border-border bg-white text-xs outline-none transition focus-within:border-primary/40 focus-within:ring-2 focus-within:ring-primary/10"
                    value={form.podTemplate ?? ''}
                    height="16rem"
                    basicSetup={{
                      bracketMatching: true,
                      closeBrackets: true,
                      foldGutter: true,
                      highlightActiveLine: true,
                      highlightActiveLineGutter: true,
                      lineNumbers: true,
                    }}
                    extensions={[codeMirrorChinesePhrases, floatingSearch, yaml(), yamlEditorTheme]}
                    placeholder="apiVersion: v1&#10;kind: Pod&#10;metadata:&#10;  name: pod-template"
                    onChange={(value) => onFormChange({ ...form, podTemplate: trimLeadingBlankLines(value) })}
                  />
                  <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] leading-5 text-sky-900">
                    <div className="font-bold">模板填写指南</div>
                    <div className="mt-1">生成模板只提供最小结构；扩展配置时请围绕 <code>flink-main-container</code> 补充。</div>
                    <div>适合填写：节点调度、污点容忍、亲和性、镜像密钥、挂载卷、环境变量、标签和注解。</div>
                    <div>不要填写：镜像、镜像拉取策略、CPU/内存资源规格；这些分别由运行时字段和作业运行资源统一管理。</div>
                  </div>
                </div>
              )}
            </div>
          </>
        ) : null}
        {isKubernetes && form.deploymentMode === 'session' ? (
          <section aria-label="SQL Gateway 可选配置" className="md:col-span-2 space-y-4 rounded-xl border border-sky-200 bg-sky-50/40 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">SQL Gateway <span className="ml-1 text-xs font-normal text-muted-foreground">可选 · 独立 Pod</span></h3>
                <p className="mt-1 text-xs text-muted-foreground">以下资源仅用于 Gateway，不计入上方 JM / TM 配置。</p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-sky-200 bg-white px-3 py-2 text-sm text-slate-700">
                <input type="checkbox" checked={form.gatewayAutoStart ?? true}
                  onChange={(event) => onFormChange({ ...form, gatewayAutoStart: event.target.checked })} />
                随 Session 启动
              </label>
            </div>
            {(form.gatewayAutoStart ?? true) ? (
              <div className="rounded-lg border border-sky-100 bg-white p-3">
                <GatewayResourceFields value={form} onChange={(value) => onFormChange({ ...form, ...value })} />
              </div>
            ) : <p className="text-xs text-muted-foreground">不随 Session 部署 Gateway。只使用 REST 时无需填写；以后仍可在“更多”中独立启动和配置。</p>}
            <p className="border-t border-sky-100 pt-3 text-xs leading-5 text-muted-foreground">保存不会立即启停 Gateway。日常维护使用“更多 → Gateway 资源配置 / 启动 / 关闭”，不需要停止 Session。</p>
          </section>
        ) : null}
      </div>
    </Modal>
  );
}
