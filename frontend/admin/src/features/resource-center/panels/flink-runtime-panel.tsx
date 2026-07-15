'use client';

import { useMemo, useState } from 'react';
import { yaml } from '@codemirror/lang-yaml';
import { EditorView } from '@codemirror/view';
import CodeMirror from '@uiw/react-codemirror';
import { ExternalLink, Search, Waypoints } from 'lucide-react';
import {
  type FlinkRuntimeRequest,
  type FlinkRuntimeResponse,
  useCheckFlinkRuntime,
  useCreateFlinkRuntime,
  useDeleteFlinkRuntime,
  useUpdateFlinkRuntime,
  useGetFlinkRuntimeOverview,
} from '@/shared/api';
import { Badge, Button, ConfirmModal, Field, Modal, SelectField } from '@/components/ui';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import {
  connectionStatusLabel,
  emptyFlinkRuntimeForm,
  extractVersionFromImageTag,
  formFromFlinkRuntime,
  normalizeFlinkRuntimeForm,
} from '@/features/resource-center/lib/resource-center-forms';
import { useRuntimeSettings } from '../hooks/use-runtime-settings';
import { useAuthStore } from '@/stores/auth-store';
import { useTenantStore } from '@/stores/tenant-store';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

function serviceExposureTypeLabel(value?: string) {
  const labels: Record<string, string> = {
    CLUSTER_IP: 'ClusterIP',
    NODE_PORT: 'NodePort',
    LOAD_BALANCER: 'LoadBalancer',
  };
  return value ? labels[value] ?? value : '-';
}

function runtimeAddressLabel(runtime: FlinkRuntimeResponse) {
  if (runtime.clusterType === 'kubernetes') {
    return serviceExposureTypeLabel(runtime.serviceExposureType);
  }
  return runtime.address ?? '-';
}

function runtimeDeploymentLabel(runtime: FlinkRuntimeResponse) {
  if (runtime.clusterType === 'kubernetes') {
    return 'Application (Operator)';
  }
  return runtime.deploymentMode ?? '-';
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

function trimLeadingBlankLines(value: string) {
  return value.replace(/^(?:[ \t]*\r?\n)+/, '');
}

export function FlinkRuntimePanel() {
  const hasToken = useAuthStore((state) => state.authenticated);
  const user = useAuthStore((state) => state.user);
  const { selectedTenantSlug, tenantOptions } = useTenantStore();
  const selectedTenant = tenantOptions.find((tenant) => tenant.tenantSlug === selectedTenantSlug) ?? tenantOptions[0];
  const canManage = user?.role === 'SUPER_ADMIN' || selectedTenant?.tenantRole === 'ADMIN';
  const runtimeSettings = useRuntimeSettings(hasToken);
  const checkFlinkRuntime = useCheckFlinkRuntime();
  const createFlinkRuntime = useCreateFlinkRuntime();
  const updateFlinkRuntime = useUpdateFlinkRuntime();
  const deleteFlinkRuntime = useDeleteFlinkRuntime();
  const runtimes = useMemo(() => runtimeSettings.runtimes.data?.list ?? [], [runtimeSettings.runtimes.data]);
  const checking = checkFlinkRuntime.isPending || runtimeSettings.runtimes.isFetching;
  const mutating = createFlinkRuntime.isPending || updateFlinkRuntime.isPending || deleteFlinkRuntime.isPending;
  const initialLoading = hasToken && !runtimeSettings.runtimes.data && (runtimeSettings.runtimes.isLoading || runtimeSettings.runtimes.isFetching);

  async function handleCheckRuntime(cluster: FlinkRuntimeResponse) {
    if (!cluster.id) return;
    try {
      const result = await checkFlinkRuntime.mutateAsync({ id: cluster.id });
      await runtimeSettings.runtimes.refetch();
      const isK8sApp = cluster.clusterType === 'kubernetes';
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
        }
        return;
      }
      if (isK8sApp) {
        toast.error(`K8s 配置「${cluster.clusterName}」不可用，请检查 Kube Config 和 Namespace 是否正确`);
        return;
      }
      toast.error(result.flinkVersion
        ? `连接「${cluster.clusterName}」不可用，当前版本 ${result.flinkVersion}；RayFlow 仅支持 Flink 2.x`
        : `连接「${cluster.clusterName}」不可用，请检查 REST 地址`);
    } catch (error) {
      await runtimeSettings.runtimes.refetch();
      toast.error(getErrorMessage(error, '检测 Flink 运行时失败'));
    }
  }

  async function handleCreateRuntime(data: FlinkRuntimeRequest) {
    try {
      await createFlinkRuntime.mutateAsync({ data });
      await runtimeSettings.runtimes.refetch();
      toast.success(`Flink 运行时「${data.clusterName}」已添加`);
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Flink 运行时失败'));
    }
  }

  async function handleUpdateRuntime(runtime: FlinkRuntimeResponse, data: FlinkRuntimeRequest) {
    if (!runtime.id) {
      toast.error(`未找到 Flink 运行时「${runtime.clusterName ?? '-'}」`);
      return;
    }
    try {
      await updateFlinkRuntime.mutateAsync({ id: runtime.id, data });
      await runtimeSettings.runtimes.refetch();
      toast.success(`Flink 运行时「${data.clusterName}」已更新`);
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Flink 运行时失败'));
    }
  }

  async function handleDeleteRuntime(runtime: FlinkRuntimeResponse) {
    if (!runtime.id) {
      toast.error(`未找到 Flink 运行时「${runtime.clusterName ?? '-'}」`);
      return;
    }
    try {
      await deleteFlinkRuntime.mutateAsync({ id: runtime.id });
      await runtimeSettings.runtimes.refetch();
      toast.success(`Flink 运行时「${runtime.clusterName}」已删除`);
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Flink 运行时失败'));
    }
  }

  return (
    <FlinkRuntimeContent
      checking={checking}
      canManage={canManage}
      initialLoading={initialLoading}
      mutating={mutating}
      onCheck={handleCheckRuntime}
      onCreate={handleCreateRuntime}
      onDelete={handleDeleteRuntime}
      onUpdate={handleUpdateRuntime}
      runtimes={runtimes}
    />
  );
}

function FlinkRuntimeContent({
  canManage,
  checking,
  initialLoading,
  mutating,
  onCheck,
  onCreate,
  onDelete,
  onUpdate,
  runtimes,
}: {
  canManage: boolean;
  checking: boolean;
  initialLoading: boolean;
  mutating: boolean;
  onCheck: (runtime: FlinkRuntimeResponse) => Promise<void>;
  onCreate: (data: FlinkRuntimeRequest) => Promise<void>;
  onDelete: (runtime: FlinkRuntimeResponse) => Promise<void>;
  onUpdate: (runtime: FlinkRuntimeResponse, data: FlinkRuntimeRequest) => Promise<void>;
  runtimes: FlinkRuntimeResponse[];
}) {
  const [keyword, setKeyword] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingRuntime, setEditingRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [pendingDeleteRuntime, setPendingDeleteRuntime] = useState<FlinkRuntimeResponse | null>(null);
  const [form, setForm] = useState<FlinkRuntimeRequest>(emptyFlinkRuntimeForm);
  const filteredRuntimes = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return runtimes;
    return runtimes.filter((runtime) =>
      [runtime.clusterName, runtime.clusterType, runtime.deploymentMode, runtime.address, runtime.gatewayAddress, runtime.serviceExposureType, runtime.flinkVersion, runtime.jarBaseline, runtime.status]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [keyword, runtimes]);
  const selectedRuntime = filteredRuntimes.find((runtime) => runtime.id === selectedId) ?? filteredRuntimes[0];
  const { data: overviewData } = useGetFlinkRuntimeOverview(
    selectedRuntime?.id ?? 0,
    {
      query: {
        enabled: Boolean(selectedRuntime?.id) && selectedRuntime?.status === 'RUNNING',
        refetchInterval: 5000,
      },
    }
  );
  const runtimeDetailItems = useMemo(() => {
    if (!selectedRuntime) return [];
    const items: Array<[string, React.ReactNode]> = [
      ['类型', selectedRuntime.clusterType ?? '-'],
      ['部署模式', runtimeDeploymentLabel(selectedRuntime)],
      [
        selectedRuntime.clusterType === 'kubernetes' ? '服务对外类型' : 'REST 地址',
        selectedRuntime.clusterType === 'standalone' && selectedRuntime.address && selectedRuntime.status === 'RUNNING' ? (
          <a
            href={`/api/flink/runtimes/${selectedRuntime.id}/ui/`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-bold text-primary hover:underline"
          >
            {selectedRuntime.address}
            <ExternalLink className="h-3 w-3" />
          </a>
        ) : (
          runtimeAddressLabel(selectedRuntime)
        ),
      ],
      ['Flink 版本', selectedRuntime.flinkVersion ?? '-'],
      ['默认并行度', selectedRuntime.defaultParallelism ? String(selectedRuntime.defaultParallelism) : '-'],
      ['Checkpoint 路径', selectedRuntime.checkpointDir ?? '-'],
      ['Savepoint 路径', selectedRuntime.savepointDir ?? '-'],
      ['描述', selectedRuntime.description ?? '-'],
    ];
    if (selectedRuntime.clusterType === 'kubernetes') {
      items.splice(
        6,
        0,
        ['Namespace', selectedRuntime.namespaceName ?? '-'],
        ['ServiceAccount', selectedRuntime.serviceAccount ?? '-'],
        ['镜像', selectedRuntime.image ?? '-'],
        ['拉取策略', selectedRuntime.imagePullPolicy ?? '-'],
        ['Kube Config', selectedRuntime.kubeConfigRef ? '已配置' : '默认 /root/.kube/config'],
        ['Pod Template', selectedRuntime.podTemplate ? '已配置' : '-'],
      );
    } else {
      items.splice(
        4,
        0,
        ['SQL Gateway', selectedRuntime.gatewayAddress ?? '-'],
        ['Gateway 状态', selectedRuntime.gatewayStatus ?? '-'],
        [
          'Standalone 依赖处理',
          selectedRuntime.jarBaseline === 'RUNTIME_MANAGED'
            ? '运行时级：Standalone 已内置全部依赖'
            : selectedRuntime.jarBaseline === 'RAYFLOW_MANAGED'
              ? '基准级：已安装 RayFlow 基准依赖'
              : '作业级：随作业提交依赖',
        ],
      );
    }
    return items;
  }, [selectedRuntime]);

  function openCreate() {
    setForm(emptyFlinkRuntimeForm);
    setCreateOpen(true);
  }

  function openEdit(runtime: FlinkRuntimeResponse) {
    setForm(formFromFlinkRuntime(runtime));
    setEditingRuntime(runtime);
  }

  async function handleCreate() {
    await onCreate(normalizeFlinkRuntimeForm(form));
    setCreateOpen(false);
    setSelectedId(null);
    setForm(emptyFlinkRuntimeForm);
  }

  async function handleUpdate() {
    if (!editingRuntime) return;
    await onUpdate(editingRuntime, normalizeFlinkRuntimeForm(form, editingRuntime));
    setEditingRuntime(null);
    setForm(emptyFlinkRuntimeForm);
  }

  async function handleDelete() {
    if (!pendingDeleteRuntime) return;
    await onDelete(pendingDeleteRuntime);
    if (selectedId === pendingDeleteRuntime.id) {
      setSelectedId(null);
    }
    setPendingDeleteRuntime(null);
  }

  return (
    initialLoading ? <ResourcePanelSkeleton /> :
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <Waypoints className="h-4 w-4 text-primary" />
            <h3 className="text-base font-bold text-foreground">Flink 运行时</h3>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={!canManage || !selectedRuntime || checking || mutating} onClick={() => selectedRuntime && void onCheck(selectedRuntime)}>测试连接</Button>
            <Button size="sm" variant="primary" disabled={!canManage || mutating} onClick={openCreate}>添加 Flink 运行时</Button>
          </div>
        </div>
        <div className="grid gap-3 border-b border-border-subtle p-5 md:grid-cols-3">
          {[
            ['Flink 运行时', String(runtimes.length)],
            ['运行中', String(runtimes.filter((runtime) => runtime.status === 'RUNNING').length)],
            ['Gateway', String(runtimes.filter((runtime) => Boolean(runtime.gatewayAddress)).length)],
          ].map(([label, value]) => (
            <div key={label} className="bg-slate-50 px-4 py-3">
              <div className="text-[11px] font-bold text-muted-foreground">{label}</div>
              <div className="mt-1 text-xl font-bold text-slate-900">{value}</div>
            </div>
          ))}
        </div>
        <div className="border-b border-border-subtle p-4">
          <div className="relative max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索 Flink 运行时"
              className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[900px]">
            <div className="grid grid-cols-[1.1fr_0.7fr_0.8fr_1.6fr_1.6fr_0.7fr_6rem] bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
              <span>名称</span>
              <span>类型</span>
              <span>模式</span>
              <span>入口</span>
              <span>SQL Gateway</span>
              <span>版本</span>
              <span className="text-right">状态</span>
            </div>
            {filteredRuntimes.length > 0 ? (
              filteredRuntimes.map((runtime) => {
                const selected = selectedRuntime?.id === runtime.id;
                return (
                  <button
                    key={runtime.id}
                    type="button"
                    onClick={() => setSelectedId(runtime.id ?? null)}
                    className={cn(
                      'grid w-full grid-cols-[1.1fr_0.7fr_0.8fr_1.6fr_1.6fr_0.7fr_6rem] border-t border-border-subtle px-4 py-3 text-left text-sm transition-colors',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                  >
                    <span className="min-w-0 truncate font-bold text-slate-900">
                      {runtime.clusterName}
                      {runtime.clusterScope === 'PLATFORM' ? <Badge tone="info" className="ml-2 shrink-0 text-[10px]">系统</Badge> : null}
                    </span>
                    <span className="min-w-0 truncate text-slate-600">{runtime.clusterType ?? '-'}</span>
                    <span className="min-w-0 truncate text-slate-600">{runtimeDeploymentLabel(runtime)}</span>
                    <span className="min-w-0 truncate text-slate-600">{runtimeAddressLabel(runtime)}</span>
                    <span className="min-w-0 truncate text-slate-600">{runtime.clusterType === 'kubernetes' ? '-' : runtime.gatewayAddress ?? '-'}</span>
                    <span className="min-w-0 truncate text-slate-600">{runtime.flinkVersion ?? '-'}</span>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(runtime.status)} /></span>
                  </button>
                );
              })
            ) : (
              <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                {runtimes.length === 0 ? '暂无 Flink 运行时，请添加真实运行时连接。' : '没有匹配的 Flink 运行时'}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="border border-border-subtle bg-white p-5">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">当前选择</div>
            <div className="mt-1 flex min-w-0 items-center gap-2 text-base font-bold text-foreground">
              <span className="truncate">{selectedRuntime?.clusterName ?? '-'}</span>
              {selectedRuntime?.clusterScope === 'PLATFORM' ? <Badge tone="info" className="shrink-0 text-[10px]">系统</Badge> : null}
            </div>
          </div>
          {selectedRuntime ? <ConnectionStatusBadge status={connectionStatusLabel(selectedRuntime.status)} /> : null}
        </div>
        <div className="mt-4 space-y-3">
          {runtimeDetailItems.map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-4 text-sm">
              <span className="shrink-0 text-muted-foreground">{label}</span>
              <span className="min-w-0 break-words text-right font-semibold text-slate-700">{value}</span>
            </div>
          ))}
        </div>
        {selectedRuntime?.status === 'RUNNING' && overviewData && (
          <div className="mt-6 border-t border-slate-100 pt-5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">实时运行指标</div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="relative overflow-hidden rounded-xl border border-slate-100 bg-slate-50/50 p-2.5 transition hover:shadow-sm">
                <div className="text-[9px] font-medium text-slate-400 truncate">TaskManagers</div>
                <div className="mt-1 text-sm font-bold text-slate-900">{overviewData.taskmanagers ?? 0}</div>
              </div>
              <div className="relative overflow-hidden rounded-xl border border-slate-100 bg-slate-50/50 p-2.5 transition hover:shadow-sm">
                <div className="text-[9px] font-medium text-slate-400 truncate">Slots 总数</div>
                <div className="mt-1 text-sm font-bold text-slate-900">{overviewData.slotsTotal ?? 0}</div>
              </div>
              <div className="relative overflow-hidden rounded-xl border border-slate-100 bg-slate-50/50 p-2.5 transition hover:shadow-sm">
                <div className="text-[9px] font-medium text-slate-400 truncate">Slots 空闲</div>
                <div className="mt-1 text-sm font-bold text-emerald-600">{overviewData.slotsAvailable ?? 0}</div>
              </div>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <div className="relative overflow-hidden rounded-xl border border-slate-100 bg-slate-50/50 p-2.5 transition hover:shadow-sm">
                <div className="text-[9px] font-medium text-slate-400 truncate">运行中 Jobs</div>
                <div className="mt-1 text-sm font-bold text-blue-600">{overviewData.jobsRunning ?? 0}</div>
              </div>
              <div className="relative overflow-hidden rounded-xl border border-slate-100 bg-slate-50/50 p-2.5 transition hover:shadow-sm">
                <div className="text-[9px] font-medium text-slate-400 truncate">已完成</div>
                <div className="mt-1 text-sm font-bold text-slate-700">{overviewData.jobsFinished ?? 0}</div>
              </div>
              <div className="relative overflow-hidden rounded-xl border border-slate-100 bg-slate-50/50 p-2.5 transition hover:shadow-sm">
                <div className="text-[9px] font-medium text-slate-400 truncate">已失败</div>
                <div className="mt-1 text-sm font-bold text-rose-600">{overviewData.jobsFailed ?? 0}</div>
              </div>
            </div>
          </div>
        )}
        <div className="mt-5 space-y-2">
          {selectedRuntime?.clusterType === 'standalone' && selectedRuntime?.status === 'RUNNING' && (
            <a
              href={`/api/flink/runtimes/${selectedRuntime.id}/ui/`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-primary/20 bg-primary/5 text-sm font-bold text-primary transition hover:bg-primary/10"
            >
              <ExternalLink className="h-4 w-4" />
              打开 Flink UI (代理)
            </a>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" disabled={!canManage || !selectedRuntime || mutating} onClick={() => selectedRuntime && openEdit(selectedRuntime)}>编辑</Button>
            <Button size="sm" variant="ghost" disabled={!canManage || !selectedRuntime || mutating} onClick={() => selectedRuntime && setPendingDeleteRuntime(selectedRuntime)}>删除</Button>
          </div>
        </div>
      </div>

      <FlinkRuntimeFormModal
        disabled={mutating}
        form={form}
        onFormChange={setForm}
        onOpenChange={setCreateOpen}
        onSubmit={handleCreate}
        open={createOpen}
        submitLabel="添加"
        title="添加 Flink 运行时"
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
      <ConfirmModal
        confirmLabel="删除"
        description={`删除后将移除 Flink 运行时「${pendingDeleteRuntime?.clusterName ?? ''}」。`}
        onClose={() => setPendingDeleteRuntime(null)}
        onConfirm={() => void handleDelete()}
        open={Boolean(pendingDeleteRuntime)}
        title="删除 Flink 运行时"
        tone="danger"
      />
    </div>
  );
}


function FlinkRuntimeFormModal({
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
}) {
  const isKubernetes = form.clusterType === 'kubernetes';
  const isKubernetesApplication = isKubernetes;
  const canSubmit = Boolean(
    form.clusterName.trim() &&
    (isKubernetes ? form.namespaceName?.trim() && form.image?.trim() : form.address?.trim() && form.gatewayAddress?.trim()),
  );
  const [k8sConfigTab, setK8sConfigTab] = useState<'kubeConfig' | 'podTemplate'>('kubeConfig');
  return (
    <Modal
      size="xl"
      disabled={disabled}
      submitDisabled={disabled || !canSubmit}
      onOpenChange={onOpenChange}
      open={open}
      submitLabel={submitLabel}
      title={title}
      onSubmit={onSubmit}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="名称" value={form.clusterName} onChange={(event) => onFormChange({ ...form, clusterName: event.target.value })} placeholder="flink-dev" required error={open && !form.clusterName.trim() ? '请输入运行时名称' : undefined} />
        <SelectField
          label="类型"
          value={form.clusterType ?? 'standalone'}
          onValueChange={(value) => onFormChange({
            ...form,
            address: value === 'kubernetes' ? '' : form.address,
            clusterType: value,
            deploymentMode: value === 'kubernetes' ? 'application' : 'session',
            gatewayAddress: value === 'kubernetes' ? '' : form.gatewayAddress,
            jarBaseline: value === 'kubernetes' ? 'UNKNOWN' : (form.jarBaseline === 'UNKNOWN' ? 'RUNTIME_MANAGED' : form.jarBaseline),
            serviceExposureType: value === 'kubernetes' ? (form.serviceExposureType || 'CLUSTER_IP') : undefined,
          })}
          options={[
            { label: 'Standalone', value: 'standalone' },
            { label: 'Kubernetes', value: 'kubernetes' },
          ]}
          required
        />
        {isKubernetes ? (
          <SelectField
            label="部署模式"
            value="application"
            onValueChange={() => onFormChange({ ...form, deploymentMode: 'application' })}
            options={[
              { label: 'Application (Operator)', value: 'application' },
            ]}
            required
          />
        ) : null}
        {!isKubernetesApplication ? (
          <>
            <Field label="REST 地址" value={form.address ?? ''} onChange={(event) => onFormChange({ ...form, address: event.target.value })} placeholder="http://flink-jobmanager:8081" required error={open && !form.address?.trim() ? '请输入 REST 地址' : undefined} />
            <Field label="SQL Gateway" value={form.gatewayAddress ?? ''} onChange={(event) => onFormChange({ ...form, gatewayAddress: event.target.value })} placeholder="http://flink-sql-gateway:8083" required error={open && !form.gatewayAddress?.trim() ? '请输入 SQL Gateway 地址' : undefined} />
            <div className="md:col-span-2">
              <SelectField
                label="Standalone 依赖处理方式"
                value={form.jarBaseline ?? 'UNKNOWN'}
                onValueChange={(value) => onFormChange({ ...form, jarBaseline: value })}
                options={[
                  { label: '作业级：随作业提交依赖', value: 'UNKNOWN' },
                  { label: '基准级：已安装 RayFlow 基准依赖', value: 'RAYFLOW_MANAGED' },
                  { label: '运行时级：Standalone 已内置全部依赖', value: 'RUNTIME_MANAGED' },
                ]}
              />
              <div className="mt-2 space-y-3 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-3 text-[11px] leading-5 text-sky-950">
                <div>
                  <div className="font-bold">如何选择</div>
                  <div>尚未安装或不确定：选择“作业级”。只安装 RayFlow 基准依赖：选择“基准级”。Standalone 运行时已内置 Paimon、CDC、Kafka、数据库驱动等全部依赖：选择“运行时级”。</div>
                  <div className="text-sky-800">该字段只记录安装状态，不会复制文件。</div>
                </div>

                {form.jarBaseline === 'RUNTIME_MANAGED' ? (
                  <div className="border-t border-sky-200 pt-2">
                    <div className="font-bold">1. 运行时自行处理依赖</div>
                    <div>确认 Paimon、CDC、Kafka、数据库驱动、UDF 等作业需要的依赖已在 SQL Gateway（如独立部署）、JM 和全部 TM 上可用。</div>
                  </div>
                ) : (
                  <div className="border-t border-sky-200 pt-2">
                    <div className="font-bold">1. 安装 RayFlow 基准依赖</div>
                    <code className="mt-1 block break-all rounded bg-white/70 px-2 py-1">make prepare-flink-runtime</code>
                    <div className="mt-1">将生成的 <code>runtime/flink/lib/rayflow/</code> 复制到 SQL Gateway（如独立部署）、JM 和全部 TM 的 <code>&lt;FLINK_HOME&gt;/lib/rayflow/</code>。</div>
                  </div>
                )}

                <div className="border-t border-sky-200 pt-2">
                  <div className="font-bold">2. 启用 S3 Plugin（使用 S3 时）</div>
                  <div>Flink 将未启用的可选组件放在 <code>&lt;FLINK_HOME&gt;/opt/</code>。按部署方式二选一：</div>
                  <div className="mt-1">官方 Docker 镜像且保留其入口脚本：在 Flink 容器的环境变量中增加：</div>
                  <code className="mt-1 block break-all rounded bg-white/70 px-2 py-1">
                    <span className="block">environment:</span>
                    <span className="block pl-3">ENABLE_BUILT_IN_PLUGINS: flink-s3-fs-hadoop-{form.flinkVersion || '2.2.1'}.jar</span>
                  </code>
                  <div className="mt-1">裸机、自建服务或未使用官方入口脚本：在每台节点执行：</div>
                  <code className="mt-1 block break-all rounded bg-white/70 px-2 py-1">rm -rf &lt;FLINK_HOME&gt;/plugins/s3-fs-hadoop &amp;&amp; mkdir -p &lt;FLINK_HOME&gt;/plugins/s3-fs-hadoop &amp;&amp; cp &lt;FLINK_HOME&gt;/opt/flink-s3-fs-hadoop-*.jar &lt;FLINK_HOME&gt;/plugins/s3-fs-hadoop/</code>
                </div>

                <div className="border-t border-sky-200 pt-2 text-sky-800">最后重建 Docker 容器，或重启裸机上的 SQL Gateway、JM 和全部 TM。CDC、Kafka 和数据库驱动仍按作业选择。</div>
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
                <div className="text-xs font-bold text-slate-800">默认资源规格</div>
                <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
                  K8s Application 作业默认继承这里的规格；作业配置内可按需覆盖。
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-5">
                <Field label="JM 内存" value={form.defaultJobManagerMemory ?? ''} onChange={(event) => onFormChange({ ...form, defaultJobManagerMemory: event.target.value })} placeholder="1024m" />
                <Field label="JM CPU" type="number" value={form.defaultJobManagerCpu ? String(form.defaultJobManagerCpu) : ''} onChange={(event) => onFormChange({ ...form, defaultJobManagerCpu: Number(event.target.value) || undefined })} placeholder="1" />
                <Field label="TM 内存" value={form.defaultTaskManagerMemory ?? ''} onChange={(event) => onFormChange({ ...form, defaultTaskManagerMemory: event.target.value })} placeholder="1024m" />
                <Field label="TM CPU" type="number" value={form.defaultTaskManagerCpu ? String(form.defaultTaskManagerCpu) : ''} onChange={(event) => onFormChange({ ...form, defaultTaskManagerCpu: Number(event.target.value) || undefined })} placeholder="1" />
                <Field label="TM Slots" type="number" value={form.defaultTaskSlots ? String(form.defaultTaskSlots) : ''} onChange={(event) => onFormChange({ ...form, defaultTaskSlots: Number(event.target.value) || undefined })} placeholder="1" />
              </div>
            </div>
            <div className="md:col-span-2">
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
                    extensions={[yaml(), yamlEditorTheme]}
                    placeholder="留空使用容器 /root/.kube/config；也可以填写 kubeconfig 路径或粘贴 kubeconfig 内容"
                    onChange={(value) => onFormChange({ ...form, kubeConfigRef: trimLeadingBlankLines(value) })}
                  />
                </label>
              ) : (
                <label className="block">
                  <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Kubernetes Pod 模板</span>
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
                    extensions={[yaml(), yamlEditorTheme]}
                    placeholder="apiVersion: v1&#10;kind: Pod&#10;metadata:&#10;  name: pod-template"
                    onChange={(value) => onFormChange({ ...form, podTemplate: trimLeadingBlankLines(value) })}
                  />
                </label>
              )}
            </div>
          </>
        ) : null}
        <div className="md:col-span-2">
          <Field label="Checkpoint 路径" value={form.checkpointDir ?? ''} onChange={(event) => onFormChange({ ...form, checkpointDir: event.target.value })} placeholder="s3://rayflow-artifacts/checkpoints" />
        </div>
        <div className="md:col-span-2">
          <Field label="Savepoint 路径" value={form.savepointDir ?? ''} onChange={(event) => onFormChange({ ...form, savepointDir: event.target.value })} placeholder="s3://rayflow-artifacts/savepoints" />
        </div>
        <div className="md:col-span-2">
          <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="Flink 运行时说明" />
        </div>
      </div>
    </Modal>
  );
}
