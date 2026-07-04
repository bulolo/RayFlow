'use client';

import { useMemo, useState } from 'react';
import {
  Database,
  DatabaseZap,
  Network,
  Package,
  Search,
  Server,
  Table2,
  Upload,
  Waypoints,
} from 'lucide-react';
import {
  type FlinkRuntimeRequest,
  type FlinkRuntimeResponse,
  type FlinkJarResourceRequest,
  type FlinkJarResourceResponse,
  type FlussClusterResponse,
  type FlussClusterRequest,
  type FlussTopicResponse,
  type FlussTopicRequest,
  type PaimonCatalogResponse,
  type PaimonCatalogRequest,
  type StarRocksConnectionResponse,
  type StarRocksConnectionRequest,
  useCheckFlinkRuntime,
  useCheckFlussCluster,
  useCheckPaimonCatalog,
  useCheckStarRocksConnection,
  useCreateFlinkJarResource,
  useCreateFlinkRuntime,
  useCreateFlussCluster,
  useCreateFlussTopic,
  useCreatePaimonCatalog,
  useCreateStarRocksConnection,
  useDeleteFlinkJarResource,
  useDeleteFlinkRuntime,
  useDeleteFlussCluster,
  useDeleteFlussTopic,
  useDeletePaimonCatalog,
  useDeleteStarRocksConnection,
  useListFlinkJarResources,
  useListFlussClusters,
  useListFlussTopics,
  useListPaimonCatalogs,
  useListStarRocksConnections,
  useUpdateFlinkJarResource,
  useUploadFlinkJarResource,
  useUpdateFlussCluster,
  useUpdateFlinkRuntime,
  useUpdateFlussTopic,
  useUpdatePaimonCatalog,
  useUpdateStarRocksConnection,
} from '@/shared/api/generated';
import { Button, ConfirmModal, Field, Modal, SelectField, Textarea } from '@/components/ui';
import { useRuntimeSettings } from '@/features/settings/hooks';
import { useAuthTokenState } from '@/hooks/use-auth-token-state';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

type ConnectionTab = 'paimon' | 'fluss' | 'starrocks' | 'flink' | 'flink-jars';

function parseJsonObject(value?: string) {
  if (!value?.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function getPaimonEndpoint(options?: string) {
  const parsedOptions = parseJsonObject(options);
  const endpoint = parsedOptions['s3.endpoint'] ?? parsedOptions['fs.s3a.endpoint'];
  return typeof endpoint === 'string' && endpoint.trim() ? endpoint.trim() : undefined;
}

function getStringOption(options: Record<string, unknown>, key: string) {
  const value = options[key];
  return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
}

function setStringOption(options: Record<string, unknown>, key: string, value: string) {
  if (value.trim()) {
    options[key] = value.trim();
  } else {
    delete options[key];
  }
}

function connectionStatusLabel(status?: string) {
  if (status === 'ACTIVE' || status === 'RUNNING') return '健康';
  if (status === 'INACTIVE' || status === 'STOPPED') return '停用';
  if (status === 'UNREACHABLE') return '不可用';
  return status || '未知';
}

const emptyFlinkRuntimeForm: FlinkRuntimeRequest = {
  address: '',
  clusterName: '',
  clusterType: 'standalone',
  deploymentMode: 'session',
  gatewayAddress: '',
  imagePullPolicy: 'IfNotPresent',
  status: 'UNREACHABLE',
};

function normalizeFlinkRuntimeForm(form: FlinkRuntimeRequest, existing?: FlinkRuntimeResponse): FlinkRuntimeRequest {
  const clusterType = form.clusterType === 'kubernetes' ? 'kubernetes' : 'standalone';
  const deploymentMode = clusterType === 'kubernetes'
    ? form.deploymentMode || 'application'
    : 'session';
  const defaultParallelism = Number(form.defaultParallelism);
  const base: FlinkRuntimeRequest = {
    address: form.address.trim(),
    checkpointDir: form.checkpointDir?.trim() || undefined,
    clusterName: form.clusterName.trim(),
    clusterType,
    defaultParallelism: Number.isFinite(defaultParallelism) && defaultParallelism > 0 ? defaultParallelism : undefined,
    deploymentMode,
    description: form.description?.trim() || undefined,
    flinkVersion: existing?.flinkVersion,
    gatewayAddress: form.gatewayAddress?.trim() || undefined,
    savepointDir: form.savepointDir?.trim() || undefined,
    status: existing?.status || 'UNREACHABLE',
  };
  if (clusterType === 'kubernetes') {
    return {
      ...base,
      image: form.image?.trim() || undefined,
      imagePullPolicy: form.imagePullPolicy || 'IfNotPresent',
      kubeConfigRef: form.kubeConfigRef?.trim() || undefined,
      namespaceName: form.namespaceName?.trim() || undefined,
      serviceAccount: form.serviceAccount?.trim() || undefined,
    };
  }
  return base;
}

function formFromFlinkRuntime(runtime?: FlinkRuntimeResponse | null): FlinkRuntimeRequest {
  if (!runtime) return emptyFlinkRuntimeForm;
  return {
    address: runtime.address ?? '',
    checkpointDir: runtime.checkpointDir ?? '',
    clusterName: runtime.clusterName ?? '',
    clusterType: runtime.clusterType ?? 'standalone',
    defaultParallelism: runtime.defaultParallelism,
    deploymentMode: runtime.deploymentMode ?? 'session',
    description: runtime.description ?? '',
    gatewayAddress: runtime.gatewayAddress ?? '',
    image: runtime.image ?? '',
    imagePullPolicy: runtime.imagePullPolicy ?? 'IfNotPresent',
    kubeConfigRef: runtime.kubeConfigRef ?? '',
    namespaceName: runtime.namespaceName ?? '',
    savepointDir: runtime.savepointDir ?? '',
    serviceAccount: runtime.serviceAccount ?? '',
    status: runtime.status ?? 'UNREACHABLE',
  };
}

export function ResourceCenterPage() {
  const hasToken = useAuthTokenState();
  const [activeConnectionTab, setActiveConnectionTab] = useState<ConnectionTab>('paimon');
  const runtimeSettings = useRuntimeSettings(hasToken && activeConnectionTab === 'flink');
  const checkFlinkRuntime = useCheckFlinkRuntime();
  const createFlinkRuntime = useCreateFlinkRuntime();
  const updateFlinkRuntime = useUpdateFlinkRuntime();
  const deleteFlinkRuntime = useDeleteFlinkRuntime();
  const flinkRuntimes = useMemo(() => runtimeSettings.runtimes.data?.list ?? [], [runtimeSettings.runtimes.data]);

  async function handleCheckFlinkRuntime(cluster: FlinkRuntimeResponse) {
    if (!cluster.id) {
      return;
    }
    const result = await checkFlinkRuntime.mutateAsync({ id: cluster.id });
    await runtimeSettings.runtimes.refetch();
    if (result.clusterReachable) {
      const gatewayMessage = result.gatewayStatus === 'RUNNING'
        ? '，SQL Gateway 正常'
        : result.gatewayStatus === 'UNREACHABLE'
          ? '，SQL Gateway 不可用'
          : '';
      toast.success(`连接「${cluster.clusterName}」检测通过，Flink ${result.flinkVersion ?? '2.x'}${gatewayMessage}`);
      return;
    }
    toast.error(result.flinkVersion
        ? `连接「${cluster.clusterName}」不可用，当前版本 ${result.flinkVersion}；RayFlow 仅支持 Flink 2.x`
        : `连接「${cluster.clusterName}」不可用，请检查 REST 地址`);
  }

  async function handleCreateFlinkRuntime(data: FlinkRuntimeRequest) {
    await createFlinkRuntime.mutateAsync({ data });
    await runtimeSettings.runtimes.refetch();
    toast.success(`Flink 运行时「${data.clusterName}」已添加`);
  }

  async function handleUpdateFlinkRuntime(runtime: FlinkRuntimeResponse, data: FlinkRuntimeRequest) {
    if (!runtime.id) {
      toast.error(`未找到 Flink 运行时「${runtime.clusterName ?? '-'}」`);
      return;
    }
    await updateFlinkRuntime.mutateAsync({ id: runtime.id, data });
    await runtimeSettings.runtimes.refetch();
    toast.success(`Flink 运行时「${data.clusterName}」已更新`);
  }

  async function handleDeleteFlinkRuntime(runtime: FlinkRuntimeResponse) {
    if (!runtime.id) {
      toast.error(`未找到 Flink 运行时「${runtime.clusterName ?? '-'}」`);
      return;
    }
    await deleteFlinkRuntime.mutateAsync({ id: runtime.id });
    await runtimeSettings.runtimes.refetch();
    toast.success(`Flink 运行时「${runtime.clusterName}」已删除`);
  }

  return (
    <main className="flex h-[calc(100vh-4rem)] min-h-0 flex-col overflow-hidden px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="mb-4 shrink-0 flex flex-col gap-3 border-b border-border pb-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-primary shadow-sm">
              <DatabaseZap className="h-4 w-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">资源中心</h1>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">统一维护连接资源，并在连接之上管理与浏览 Catalog、Topic、库表、Schema 和数据预览。</p>
        </div>
      </div>

      <ConnectionResources
        activeTab={activeConnectionTab}
        checkingFlink={checkFlinkRuntime.isPending || runtimeSettings.runtimes.isFetching}
        checkFlinkRuntime={handleCheckFlinkRuntime}
        flinkRuntimes={flinkRuntimes}
        mutatingFlink={
          createFlinkRuntime.isPending
          || updateFlinkRuntime.isPending
          || deleteFlinkRuntime.isPending
        }
        onCreateFlinkRuntime={handleCreateFlinkRuntime}
        onDeleteFlinkRuntime={handleDeleteFlinkRuntime}
        onTabChange={setActiveConnectionTab}
        onUpdateFlinkRuntime={handleUpdateFlinkRuntime}
      />
    </main>
  );
}

function ConnectionResources({
  activeTab,
  checkingFlink,
  checkFlinkRuntime,
  flinkRuntimes,
  mutatingFlink,
  onCreateFlinkRuntime,
  onDeleteFlinkRuntime,
  onTabChange,
  onUpdateFlinkRuntime,
}: {
  activeTab: ConnectionTab;
  checkingFlink: boolean;
  checkFlinkRuntime: (runtime: FlinkRuntimeResponse) => Promise<void>;
  flinkRuntimes: FlinkRuntimeResponse[];
  mutatingFlink: boolean;
  onCreateFlinkRuntime: (data: FlinkRuntimeRequest) => Promise<void>;
  onDeleteFlinkRuntime: (runtime: FlinkRuntimeResponse) => Promise<void>;
  onTabChange: (tab: ConnectionTab) => void;
  onUpdateFlinkRuntime: (runtime: FlinkRuntimeResponse, data: FlinkRuntimeRequest) => Promise<void>;
}) {
  const tabs: Array<{ icon: typeof Database; key: ConnectionTab; label: string }> = [
    { key: 'paimon', label: 'Paimon', icon: Database },
    { key: 'fluss', label: 'Fluss 集群', icon: Network },
    { key: 'starrocks', label: 'StarRocks', icon: Server },
    { key: 'flink', label: 'Flink 运行时', icon: Waypoints },
    { key: 'flink-jars', label: 'Flink JAR', icon: Package },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden border border-border/50 bg-white px-6 py-5 lg:px-8">
      <div className="shrink-0 flex gap-2 overflow-x-auto border-b border-border-subtle pb-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onTabChange(tab.key)}
              className={cn(
                'inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-bold transition-colors',
                active ? 'bg-primary/10 text-primary ring-1 ring-primary/20' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900',
              )}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto pt-5">
        {activeTab === 'paimon' ? (
          <PaimonConnectionsPanel />
        ) : null}
        {activeTab === 'fluss' ? (
          <FlussConnectionsPanel />
        ) : null}
        {activeTab === 'starrocks' ? (
          <StarRocksConnectionsPanel />
        ) : null}
        {activeTab === 'flink' ? (
          <FlinkRuntimePanel
            checking={checkingFlink}
            mutating={mutatingFlink}
            onCheck={checkFlinkRuntime}
            onCreate={onCreateFlinkRuntime}
            onDelete={onDeleteFlinkRuntime}
            onUpdate={onUpdateFlinkRuntime}
            runtimes={flinkRuntimes}
          />
        ) : null}
        {activeTab === 'flink-jars' ? (
          <FlinkJarResourcesPanel />
        ) : null}
      </div>
    </div>
  );
}

function FlinkRuntimePanel({
  checking,
  mutating,
  onCheck,
  onCreate,
  onDelete,
  onUpdate,
  runtimes,
}: {
  checking: boolean;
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
      [runtime.clusterName, runtime.clusterType, runtime.deploymentMode, runtime.address, runtime.gatewayAddress, runtime.flinkVersion, runtime.status]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [keyword, runtimes]);
  const selectedRuntime = filteredRuntimes.find((runtime) => runtime.id === selectedId) ?? filteredRuntimes[0];
  const runtimeDetailItems = useMemo(() => {
    if (!selectedRuntime) return [];
    const items: Array<[string, string]> = [
      ['类型', selectedRuntime.clusterType ?? '-'],
      ['部署模式', selectedRuntime.deploymentMode ?? '-'],
      ['REST 地址', selectedRuntime.address ?? '-'],
      ['SQL Gateway', selectedRuntime.gatewayAddress ?? '-'],
      ['Gateway 状态', selectedRuntime.gatewayStatus ?? '-'],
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
        ['Kube Config', selectedRuntime.kubeConfigRef ?? '-'],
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
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <Waypoints className="h-4 w-4 text-primary" />
            <h3 className="text-base font-bold text-foreground">Flink 运行时</h3>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={!selectedRuntime || checking || mutating} onClick={() => selectedRuntime && void onCheck(selectedRuntime)}>测试连接</Button>
            <Button size="sm" variant="primary" disabled={mutating} onClick={openCreate}>添加 Flink 运行时</Button>
          </div>
        </div>
        <div className="grid gap-3 border-b border-border-subtle p-5 md:grid-cols-3">
          {[
            ['运行时', String(runtimes.length)],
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
              className="h-9 w-full rounded-lg border border-border-subtle bg-white pl-9 pr-3 text-sm font-medium outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[900px]">
            <div className="grid grid-cols-[1.1fr_0.7fr_0.8fr_1.6fr_1.6fr_0.7fr_6rem] bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
              <span>名称</span>
              <span>类型</span>
              <span>模式</span>
              <span>REST 地址</span>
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
                    <span className="min-w-0 truncate font-bold text-slate-900">{runtime.clusterName}</span>
                    <span className="min-w-0 truncate text-slate-600">{runtime.clusterType ?? '-'}</span>
                    <span className="min-w-0 truncate text-slate-600">{runtime.deploymentMode ?? '-'}</span>
                    <span className="min-w-0 truncate text-slate-600">{runtime.address ?? '-'}</span>
                    <span className="min-w-0 truncate text-slate-600">{runtime.gatewayAddress ?? '-'}</span>
                    <span className="min-w-0 truncate text-slate-600">{runtime.flinkVersion ?? '-'}</span>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(runtime.status)} /></span>
                  </button>
                );
              })
            ) : (
              <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                {runtimes.length === 0 ? '暂无 Flink 运行时，请添加真实运行时连接。' : '没有匹配的运行时'}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="border border-border-subtle bg-white p-5">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">当前选择</div>
            <div className="mt-1 text-base font-bold text-foreground">{selectedRuntime?.clusterName ?? '-'}</div>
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
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button size="sm" disabled={!selectedRuntime || mutating} onClick={() => selectedRuntime && openEdit(selectedRuntime)}>编辑</Button>
          <Button size="sm" variant="ghost" disabled={!selectedRuntime || mutating} onClick={() => selectedRuntime && setPendingDeleteRuntime(selectedRuntime)}>删除</Button>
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
  return (
    <Modal
      className="w-[min(56rem,calc(100vw-2rem))] max-w-none"
      disabled={disabled}
      onOpenChange={onOpenChange}
      open={open}
      submitLabel={submitLabel}
      title={title}
      onSubmit={onSubmit}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="名称" value={form.clusterName} onChange={(event) => onFormChange({ ...form, clusterName: event.target.value })} placeholder="flink-dev" />
        <SelectField
          label="类型"
          value={form.clusterType ?? 'standalone'}
          onValueChange={(value) => onFormChange({
            ...form,
            clusterType: value,
            deploymentMode: value === 'kubernetes' ? 'application' : 'session',
          })}
          options={[
            { label: 'Standalone', value: 'standalone' },
            { label: 'Kubernetes', value: 'kubernetes' },
          ]}
        />
        {isKubernetes ? (
          <SelectField
            label="部署模式"
            value={form.deploymentMode ?? 'application'}
            onValueChange={(value) => onFormChange({ ...form, deploymentMode: value })}
            options={[
              { label: 'Application', value: 'application' },
              { label: 'Session', value: 'session' },
            ]}
          />
        ) : null}
        <Field label="REST 地址" value={form.address} onChange={(event) => onFormChange({ ...form, address: event.target.value })} placeholder="http://flink-jobmanager:8081" />
        <Field label="SQL Gateway" value={form.gatewayAddress ?? ''} onChange={(event) => onFormChange({ ...form, gatewayAddress: event.target.value })} placeholder="http://flink-sql-gateway:8083" />
        <Field label="默认并行度" type="number" value={form.defaultParallelism ? String(form.defaultParallelism) : ''} onChange={(event) => onFormChange({ ...form, defaultParallelism: Number(event.target.value) || undefined })} placeholder="1" />
        {isKubernetes ? (
          <>
            <Field label="Namespace" value={form.namespaceName ?? ''} onChange={(event) => onFormChange({ ...form, namespaceName: event.target.value })} placeholder="default" />
            <Field label="ServiceAccount" value={form.serviceAccount ?? ''} onChange={(event) => onFormChange({ ...form, serviceAccount: event.target.value })} placeholder="flink" />
            <Field label="镜像" value={form.image ?? ''} onChange={(event) => onFormChange({ ...form, image: event.target.value })} placeholder="flink:2.3.0" />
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
            <div className="md:col-span-2">
              <Field label="Kube Config 引用" value={form.kubeConfigRef ?? ''} onChange={(event) => onFormChange({ ...form, kubeConfigRef: event.target.value })} placeholder="kubeconfig-secret-or-ref" />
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
          <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="运行时说明" />
        </div>
      </div>
    </Modal>
  );
}

const emptyFlinkJarForm: FlinkJarResourceRequest = {
  compatibleFlinkVersion: '2.x',
  resourceName: '',
  resourceVersion: '1.0.0',
  status: 'ACTIVE',
  storageUri: '',
};

function normalizeFlinkJarForm(form: FlinkJarResourceRequest): FlinkJarResourceRequest {
  return {
    checksum: form.checksum?.trim() || undefined,
    compatibleFlinkVersion: form.compatibleFlinkVersion?.trim() || '2.x',
    resourceName: form.resourceName.trim(),
    resourceVersion: form.resourceVersion?.trim() || '1.0.0',
    status: form.status || 'ACTIVE',
    storageUri: form.storageUri.trim(),
  };
}

function inferJarResourceName(filename?: string) {
  return (filename ?? '')
    .replace(/\.jar$/i, '')
    .replace(/[-_.]v?\d+(?:\.\d+){1,3}(?:[-_.]?(?:SNAPSHOT|RELEASE|FINAL|RC\d*|BETA\d*|ALPHA\d*))?$/i, '');
}

function inferJarResourceVersion(filename?: string) {
  const match = (filename ?? '').replace(/\.jar$/i, '').match(/[-_.](v?\d+(?:\.\d+){1,3}(?:[-_.]?(?:SNAPSHOT|RELEASE|FINAL|RC\d*|BETA\d*|ALPHA\d*))?)$/i);
  if (!match?.[1]) return '1.0.0';
  return match[1].replace(/^v/i, '');
}

function FlinkJarResourcesPanel() {
  const hasToken = useAuthTokenState();
  const resources = useListFlinkJarResources(undefined, { query: { enabled: hasToken, refetchOnMount: 'always' } });
  const createResource = useCreateFlinkJarResource();
  const updateResource = useUpdateFlinkJarResource();
  const deleteResource = useDeleteFlinkJarResource();
  const uploadResource = useUploadFlinkJarResource();
  const rows = useMemo(() => resources.data?.list ?? [], [resources.data?.list]);
  const [keyword, setKeyword] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingResource, setEditingResource] = useState<FlinkJarResourceResponse | null>(null);
  const [pendingDeleteResource, setPendingDeleteResource] = useState<FlinkJarResourceResponse | null>(null);
  const [form, setForm] = useState<FlinkJarResourceRequest>(emptyFlinkJarForm);
  const filteredRows = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return rows;
    return rows.filter((row) =>
      [row.resourceName, row.resourceVersion, row.compatibleFlinkVersion, row.storageUri, row.status]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [keyword, rows]);
  const selectedResource = filteredRows.find((row) => row.id === selectedId) ?? filteredRows[0];
  const saving = uploading || uploadResource.isPending || createResource.isPending || updateResource.isPending || deleteResource.isPending;

  function resetForm() {
    setForm(emptyFlinkJarForm);
  }

  function openCreate() {
    resetForm();
    setCreateOpen(true);
  }

  function openUpload() {
    resetForm();
    setUploadFile(null);
    setUploadOpen(true);
  }

  function handleUploadFileChange(file: File | null) {
    setUploadFile(file);
    if (!file) return;
    setForm((current) => ({
      ...current,
      resourceName: current.resourceName || inferJarResourceName(file.name),
      resourceVersion: !current.resourceVersion || current.resourceVersion === '1.0.0'
        ? inferJarResourceVersion(file.name)
        : current.resourceVersion,
    }));
  }

  function openEdit(resource: FlinkJarResourceResponse) {
    setForm({
      checksum: resource.checksum ?? '',
      compatibleFlinkVersion: resource.compatibleFlinkVersion ?? '2.x',
      resourceName: resource.resourceName ?? '',
      resourceVersion: resource.resourceVersion ?? '1.0.0',
      status: resource.status ?? 'ACTIVE',
      storageUri: resource.storageUri ?? '',
    });
    setEditingResource(resource);
  }

  async function handleCreate() {
    try {
      await createResource.mutateAsync({ data: normalizeFlinkJarForm(form) });
      toast.success(`Flink JAR「${form.resourceName}」已添加`);
      setCreateOpen(false);
      resetForm();
      await resources.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Flink JAR 资源失败'));
    }
  }

  async function handleUpload() {
    if (!uploadFile) {
      toast.error('请选择 JAR 文件');
      return;
    }
    try {
      setUploading(true);
      const payload = normalizeFlinkJarForm({ ...form, storageUri: 's3://upload-placeholder' });
      const uploaded = await uploadResource.mutateAsync({
        data: { file: uploadFile },
        params: {
          compatibleFlinkVersion: payload.compatibleFlinkVersion ?? '2.x',
          resourceName: payload.resourceName || inferJarResourceName(uploadFile.name),
          resourceVersion: payload.resourceVersion || inferJarResourceVersion(uploadFile.name),
          status: payload.status ?? 'ACTIVE',
        },
      });
      toast.success(`Flink JAR「${uploaded.resourceName ?? payload.resourceName}」已上传`);
      setUploadOpen(false);
      setUploadFile(null);
      resetForm();
      await resources.refetch();
      setSelectedId(uploaded.id ?? null);
    } catch (error) {
      toast.error(getErrorMessage(error, '上传 Flink JAR 资源失败'));
    } finally {
      setUploading(false);
    }
  }

  async function handleUpdate() {
    if (!editingResource?.id) return;
    try {
      await updateResource.mutateAsync({ id: editingResource.id, data: normalizeFlinkJarForm(form) });
      toast.success(`Flink JAR「${form.resourceName}」已更新`);
      setEditingResource(null);
      resetForm();
      await resources.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Flink JAR 资源失败'));
    }
  }

  async function handleDelete() {
    if (!pendingDeleteResource?.id) return;
    try {
      await deleteResource.mutateAsync({ id: pendingDeleteResource.id });
      toast.success(`Flink JAR「${pendingDeleteResource.resourceName}」已删除`);
      setPendingDeleteResource(null);
      if (selectedId === pendingDeleteResource.id) {
        setSelectedId(null);
      }
      await resources.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Flink JAR 资源失败'));
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-primary" />
            <h3 className="text-base font-bold text-foreground">Flink JAR 资源</h3>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="primary" onClick={openUpload}>
              <Upload className="h-3.5 w-3.5" />
              上传 JAR
            </Button>
            <Button size="sm" onClick={openCreate}>登记已有 S3</Button>
          </div>
        </div>
        <div className="grid gap-3 border-b border-border-subtle p-5 md:grid-cols-2">
          {[
            ['JAR', String(rows.length)],
            ['启用', String(rows.filter((row) => row.status === 'ACTIVE').length)],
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
              placeholder="搜索 JAR 资源"
              className="h-9 w-full rounded-lg border border-border-subtle bg-white pl-9 pr-3 text-sm font-medium outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[920px]">
            <div className="grid grid-cols-[1.1fr_0.7fr_0.8fr_2fr_6rem] bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
              <span>名称</span>
              <span>版本</span>
              <span>兼容</span>
              <span>S3 地址</span>
              <span className="text-right">状态</span>
            </div>
            {filteredRows.length > 0 ? (
              filteredRows.map((row) => {
                const selected = selectedResource?.id === row.id;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSelectedId(row.id ?? null)}
                    className={cn(
                      'grid w-full grid-cols-[1.1fr_0.7fr_0.8fr_2fr_6rem] border-t border-border-subtle px-4 py-3 text-left text-sm transition-colors',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                  >
                    <span className="min-w-0 truncate font-bold text-slate-900">{row.resourceName}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.resourceVersion}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.compatibleFlinkVersion}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.storageUri}</span>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.status)} /></span>
                  </button>
                );
              })
            ) : (
              <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                {rows.length === 0 ? '暂无 Flink JAR 资源，请添加依赖资源。' : '没有匹配的 JAR 资源'}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="border border-border-subtle bg-white p-5">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">当前选择</div>
            <div className="mt-1 text-base font-bold text-foreground">{selectedResource?.resourceName ?? '-'}</div>
          </div>
          {selectedResource ? <ConnectionStatusBadge status={connectionStatusLabel(selectedResource.status)} /> : null}
        </div>
        <div className="mt-4 space-y-3">
          {[
            ['版本', selectedResource?.resourceVersion ?? '-'],
            ['兼容 Flink', selectedResource?.compatibleFlinkVersion ?? '-'],
            ['Checksum', selectedResource?.checksum ?? '-'],
            ['S3 地址', selectedResource?.storageUri ?? '-'],
          ].map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-4 text-sm">
              <span className="shrink-0 text-muted-foreground">{label}</span>
              <span className="min-w-0 break-words text-right font-semibold text-slate-700">{value}</span>
            </div>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button size="sm" disabled={!selectedResource} onClick={() => selectedResource && openEdit(selectedResource)}>编辑</Button>
          <Button size="sm" variant="ghost" disabled={!selectedResource} onClick={() => selectedResource && setPendingDeleteResource(selectedResource)}>删除</Button>
        </div>
      </div>

      <FlinkJarUploadModal
        disabled={saving}
        file={uploadFile}
        form={form}
        onFileChange={handleUploadFileChange}
        onFormChange={setForm}
        onOpenChange={setUploadOpen}
        onSubmit={handleUpload}
        open={uploadOpen}
      />
      <FlinkJarFormModal disabled={saving} form={form} onFormChange={setForm} onOpenChange={setCreateOpen} onSubmit={handleCreate} open={createOpen} submitLabel="添加" title="登记已有 S3 JAR" />
      <FlinkJarFormModal
        disabled={saving}
        form={form}
        onFormChange={setForm}
        onOpenChange={(open) => {
          if (!open) setEditingResource(null);
        }}
        onSubmit={handleUpdate}
        open={Boolean(editingResource)}
        submitLabel="保存"
        title={`编辑 ${editingResource?.resourceName ?? ''}`}
      />
      <ConfirmModal confirmLabel="删除" description={`删除后将移除 Flink JAR「${pendingDeleteResource?.resourceName ?? ''}」。`} onClose={() => setPendingDeleteResource(null)} onConfirm={handleDelete} open={Boolean(pendingDeleteResource)} title="删除 Flink JAR 资源" tone="danger" />
    </div>
  );
}

function FlinkJarUploadModal({
  disabled,
  file,
  form,
  onFileChange,
  onFormChange,
  onOpenChange,
  onSubmit,
  open,
}: {
  disabled?: boolean;
  file: File | null;
  form: FlinkJarResourceRequest;
  onFileChange: (file: File | null) => void;
  onFormChange: (form: FlinkJarResourceRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
}) {
  return (
    <Modal disabled={disabled} onOpenChange={onOpenChange} open={open} submitLabel="上传" title="上传 Flink JAR" onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <label className="md:col-span-2 block">
          <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">JAR 文件</span>
          <input
            type="file"
            accept=".jar"
            disabled={disabled}
            onChange={(event) => onFileChange(event.target.files?.[0] ?? null)}
            className="block w-full rounded-lg border border-border bg-white px-3 py-2 text-sm font-medium text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-primary/10 file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-primary disabled:cursor-not-allowed disabled:opacity-50"
          />
          {file ? <span className="mt-1.5 block truncate text-xs font-semibold text-muted-foreground">{file.name}</span> : null}
        </label>
        <Field label="资源名称" value={form.resourceName} onChange={(event) => onFormChange({ ...form, resourceName: event.target.value })} placeholder={inferJarResourceName(file?.name) || 'paimon-s3-bundle'} />
        <Field label="版本" value={form.resourceVersion ?? ''} onChange={(event) => onFormChange({ ...form, resourceVersion: event.target.value })} placeholder="1.0.0" />
        <Field label="兼容 Flink 版本" value={form.compatibleFlinkVersion ?? ''} onChange={(event) => onFormChange({ ...form, compatibleFlinkVersion: event.target.value })} placeholder="2.x" />
        <SelectField
          label="状态"
          value={form.status ?? 'ACTIVE'}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
      </div>
    </Modal>
  );
}

function FlinkJarFormModal({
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
  form: FlinkJarResourceRequest;
  onFormChange: (form: FlinkJarResourceRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  return (
    <Modal disabled={disabled} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="资源名称" value={form.resourceName} onChange={(event) => onFormChange({ ...form, resourceName: event.target.value })} placeholder="paimon-s3-bundle" />
        <Field label="版本" value={form.resourceVersion ?? ''} onChange={(event) => onFormChange({ ...form, resourceVersion: event.target.value })} placeholder="1.0.0" />
        <Field label="兼容 Flink 版本" value={form.compatibleFlinkVersion ?? ''} onChange={(event) => onFormChange({ ...form, compatibleFlinkVersion: event.target.value })} placeholder="2.x" />
        <SelectField
          label="状态"
          value={form.status ?? 'ACTIVE'}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <div className="md:col-span-2">
          <Field label="S3 地址" value={form.storageUri} onChange={(event) => onFormChange({ ...form, storageUri: event.target.value })} placeholder="s3://rayflow-artifacts/flink-jars/default/connector/1.0.0/connector-1.0.0.jar" />
        </div>
        <div className="md:col-span-2">
          <Field label="Checksum" value={form.checksum ?? ''} onChange={(event) => onFormChange({ ...form, checksum: event.target.value })} placeholder="sha256:..." />
        </div>
      </div>
    </Modal>
  );
}

const emptyFlussClusterForm: FlussClusterRequest = {
  bootstrapServers: '',
  clusterName: '',
  defaultDatabase: 'default',
  description: '',
  status: 'ACTIVE',
};

function normalizeFlussClusterForm(form: FlussClusterRequest): FlussClusterRequest {
  return {
    bootstrapServers: form.bootstrapServers.trim(),
    clusterName: form.clusterName.trim(),
    defaultDatabase: form.defaultDatabase?.trim() || 'default',
    description: form.description?.trim() || undefined,
    status: form.status || 'ACTIVE',
  };
}

function emptyFlussTopicForm(clusterId: number): FlussTopicRequest {
  return {
    bucketCount: 1,
    clusterId,
    description: '',
    namespaceName: 'default',
    replicationFactor: 1,
    status: 'CREATED',
    topicName: '',
  };
}

function normalizeFlussTopicForm(form: FlussTopicRequest): FlussTopicRequest {
  return {
    bucketCount: Number(form.bucketCount) || 1,
    clusterId: Number(form.clusterId),
    description: form.description?.trim() || undefined,
    namespaceName: form.namespaceName?.trim() || 'default',
    replicationFactor: Number(form.replicationFactor) || 1,
    status: form.status || 'CREATED',
    topicName: form.topicName.trim(),
  };
}

function FlussConnectionsPanel() {
  const hasToken = useAuthTokenState();
  const clusters = useListFlussClusters(undefined, { query: { enabled: hasToken, refetchOnMount: 'always' } });
  const topics = useListFlussTopics({ is_pager: 0, page: 1, size: 500 }, { query: { enabled: hasToken, refetchOnMount: 'always' } });
  const createCluster = useCreateFlussCluster();
  const updateCluster = useUpdateFlussCluster();
  const deleteCluster = useDeleteFlussCluster();
  const checkCluster = useCheckFlussCluster();
  const createTopic = useCreateFlussTopic();
  const updateTopic = useUpdateFlussTopic();
  const deleteTopic = useDeleteFlussTopic();
  const clusterRows = useMemo(() => clusters.data?.list ?? [], [clusters.data?.list]);
  const topicRows = useMemo(() => topics.data?.list ?? [], [topics.data?.list]);
  const [keyword, setKeyword] = useState('');
  const [selectedClusterId, setSelectedClusterId] = useState<number | null>(null);
  const [clusterCreateOpen, setClusterCreateOpen] = useState(false);
  const [editingCluster, setEditingCluster] = useState<FlussClusterResponse | null>(null);
  const [pendingDeleteCluster, setPendingDeleteCluster] = useState<FlussClusterResponse | null>(null);
  const [clusterForm, setClusterForm] = useState<FlussClusterRequest>(emptyFlussClusterForm);
  const [topicCreateOpen, setTopicCreateOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState<FlussTopicResponse | null>(null);
  const [pendingDeleteTopic, setPendingDeleteTopic] = useState<FlussTopicResponse | null>(null);
  const [topicForm, setTopicForm] = useState<FlussTopicRequest>(emptyFlussTopicForm(0));
  const filteredClusters = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return clusterRows;
    return clusterRows.filter((row) =>
      [row.clusterName, row.bootstrapServers, row.defaultDatabase, row.status]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [clusterRows, keyword]);
  const selectedCluster = filteredClusters.find((row) => row.id === selectedClusterId) ?? filteredClusters[0];
  const currentTopics = useMemo(
    () => topicRows.filter((topic) => topic.clusterId === selectedCluster?.id),
    [selectedCluster?.id, topicRows],
  );
  const saving =
    createCluster.isPending ||
    updateCluster.isPending ||
    deleteCluster.isPending ||
    checkCluster.isPending ||
    createTopic.isPending ||
    updateTopic.isPending ||
    deleteTopic.isPending;

  function openCreateCluster() {
    setClusterForm(emptyFlussClusterForm);
    setClusterCreateOpen(true);
  }

  function openEditCluster(cluster: FlussClusterResponse) {
    setClusterForm({
      bootstrapServers: cluster.bootstrapServers ?? '',
      clusterName: cluster.clusterName ?? '',
      defaultDatabase: cluster.defaultDatabase ?? 'default',
      description: cluster.description ?? '',
      status: cluster.status ?? 'ACTIVE',
    });
    setEditingCluster(cluster);
  }

  function openCreateTopic() {
    if (!selectedCluster?.id) return;
    setTopicForm(emptyFlussTopicForm(selectedCluster.id));
    setTopicCreateOpen(true);
  }

  function openEditTopic(topic: FlussTopicResponse) {
    setTopicForm({
      bucketCount: topic.bucketCount ?? 1,
      clusterId: topic.clusterId ?? selectedCluster?.id ?? 0,
      description: topic.description ?? '',
      namespaceName: topic.namespaceName ?? 'default',
      replicationFactor: topic.replicationFactor ?? 1,
      status: topic.status ?? 'CREATED',
      topicName: topic.topicName ?? '',
    });
    setEditingTopic(topic);
  }

  async function handleCreateCluster() {
    try {
      await createCluster.mutateAsync({ data: normalizeFlussClusterForm(clusterForm) });
      toast.success(`Fluss 集群「${clusterForm.clusterName}」已添加`);
      setClusterCreateOpen(false);
      setClusterForm(emptyFlussClusterForm);
      await clusters.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Fluss 集群失败'));
    }
  }

  async function handleUpdateCluster() {
    if (!editingCluster?.id) return;
    try {
      await updateCluster.mutateAsync({ id: editingCluster.id, data: normalizeFlussClusterForm(clusterForm) });
      toast.success(`Fluss 集群「${clusterForm.clusterName}」已更新`);
      setEditingCluster(null);
      setClusterForm(emptyFlussClusterForm);
      await clusters.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Fluss 集群失败'));
    }
  }

  async function handleDeleteCluster() {
    if (!pendingDeleteCluster?.id) return;
    try {
      await deleteCluster.mutateAsync({ id: pendingDeleteCluster.id });
      toast.success(`Fluss 集群「${pendingDeleteCluster.clusterName}」已删除`);
      setPendingDeleteCluster(null);
      if (selectedClusterId === pendingDeleteCluster.id) {
        setSelectedClusterId(null);
      }
      await Promise.all([clusters.refetch(), topics.refetch()]);
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Fluss 集群失败'));
    }
  }

  async function handleCheckCluster() {
    if (!selectedCluster?.id) return;
    try {
      const ok = await checkCluster.mutateAsync({ id: selectedCluster.id });
      if (ok) {
        toast.success(`Fluss 集群「${selectedCluster.clusterName}」连通正常`);
        return;
      }
      toast.error(`Fluss 集群「${selectedCluster.clusterName}」连通失败`);
    } catch (error) {
      toast.error(getErrorMessage(error, '检测 Fluss 集群失败'));
    }
  }

  async function handleCreateTopic() {
    try {
      await createTopic.mutateAsync({ data: normalizeFlussTopicForm(topicForm) });
      toast.success(`Fluss Topic「${topicForm.topicName}」已创建`);
      setTopicCreateOpen(false);
      setTopicForm(emptyFlussTopicForm(selectedCluster?.id ?? 0));
      await topics.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '创建 Fluss Topic 失败'));
    }
  }

  async function handleUpdateTopic() {
    if (!editingTopic?.id) return;
    try {
      await updateTopic.mutateAsync({ id: editingTopic.id, data: normalizeFlussTopicForm(topicForm) });
      toast.success(`Fluss Topic「${topicForm.topicName}」已更新`);
      setEditingTopic(null);
      setTopicForm(emptyFlussTopicForm(selectedCluster?.id ?? 0));
      await topics.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Fluss Topic 失败'));
    }
  }

  async function handleDeleteTopic() {
    if (!pendingDeleteTopic?.id) return;
    try {
      await deleteTopic.mutateAsync({ id: pendingDeleteTopic.id });
      toast.success(`Fluss Topic「${pendingDeleteTopic.topicName}」已删除`);
      setPendingDeleteTopic(null);
      await topics.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Fluss Topic 失败'));
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-5">
        <div className="border border-border-subtle bg-white">
          <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-2">
              <Network className="h-4 w-4 text-primary" />
              <h3 className="text-base font-bold text-foreground">Fluss 集群</h3>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" disabled={!selectedCluster || saving} onClick={handleCheckCluster}>测试连接</Button>
              <Button size="sm" variant="primary" onClick={openCreateCluster}>添加 Fluss 集群</Button>
            </div>
          </div>
          <div className="grid gap-3 border-b border-border-subtle p-5 md:grid-cols-3">
            {[
              ['集群', String(clusterRows.length)],
              ['Topic', String(topicRows.length)],
              ['启用', String(clusterRows.filter((row) => row.status === 'ACTIVE').length)],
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
                placeholder="搜索 Fluss 集群"
                className="h-9 w-full rounded-lg border border-border-subtle bg-white pl-9 pr-3 text-sm font-medium outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <div className="min-w-[760px]">
              <div className="grid grid-cols-[1fr_1.4fr_1fr_6rem] bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
                <span>名称</span>
                <span>Bootstrap</span>
                <span>默认库</span>
                <span className="text-right">状态</span>
              </div>
              {filteredClusters.length > 0 ? (
                filteredClusters.map((row) => {
                  const selected = selectedCluster?.id === row.id;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => setSelectedClusterId(row.id ?? null)}
                      className={cn(
                        'grid w-full grid-cols-[1fr_1.4fr_1fr_6rem] border-t border-border-subtle px-4 py-3 text-left text-sm transition-colors',
                        selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                      )}
                    >
                      <span className="min-w-0 truncate font-bold text-slate-900">{row.clusterName}</span>
                      <span className="min-w-0 truncate text-slate-600">{row.bootstrapServers}</span>
                      <span className="min-w-0 truncate text-slate-600">{row.defaultDatabase}</span>
                      <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.status)} /></span>
                    </button>
                  );
                })
              ) : (
                <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                  {clusterRows.length === 0 ? '暂无 Fluss 集群，请添加真实连接。' : '没有匹配的集群'}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="border border-border-subtle bg-white">
          <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-2">
              <Table2 className="h-4 w-4 text-primary" />
              <h3 className="text-base font-bold text-foreground">Topic</h3>
            </div>
            <Button size="sm" variant="primary" disabled={!selectedCluster?.id} onClick={openCreateTopic}>创建 Topic</Button>
          </div>
          <div className="overflow-x-auto">
            <div className="min-w-[760px]">
              <div className="grid grid-cols-[1.2fr_1fr_0.7fr_0.7fr_0.8fr_7rem] bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
                <span>Topic</span>
                <span>Namespace</span>
                <span>Bucket</span>
                <span>副本</span>
                <span>状态</span>
                <span className="text-right">操作</span>
              </div>
              {currentTopics.length > 0 ? (
                currentTopics.map((topic) => (
                  <div key={topic.id} className="grid grid-cols-[1.2fr_1fr_0.7fr_0.7fr_0.8fr_7rem] border-t border-border-subtle px-4 py-3 text-sm">
                    <span className="min-w-0 truncate font-bold text-slate-900">{topic.topicName}</span>
                    <span className="min-w-0 truncate text-slate-600">{topic.namespaceName}</span>
                    <span className="text-slate-600">{topic.bucketCount}</span>
                    <span className="text-slate-600">{topic.replicationFactor}</span>
                    <span><ConnectionStatusBadge status={connectionStatusLabel(topic.status)} /></span>
                    <span className="flex justify-end gap-2">
                      <Button size="sm" onClick={() => openEditTopic(topic)}>编辑</Button>
                      <Button size="sm" variant="ghost" onClick={() => setPendingDeleteTopic(topic)}>删除</Button>
                    </span>
                  </div>
                ))
              ) : (
                <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                  {selectedCluster ? '当前 Fluss 集群暂无 Topic。' : '请先选择 Fluss 集群。'}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="border border-border-subtle bg-white p-5">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">当前选择</div>
            <div className="mt-1 text-base font-bold text-foreground">{selectedCluster?.clusterName ?? '-'}</div>
          </div>
          {selectedCluster ? <ConnectionStatusBadge status={connectionStatusLabel(selectedCluster.status)} /> : null}
        </div>
        <div className="mt-4 space-y-3">
          {[
            ['Bootstrap', selectedCluster?.bootstrapServers ?? '-'],
            ['默认库', selectedCluster?.defaultDatabase ?? '-'],
            ['Topic', String(currentTopics.length)],
            ['连接类型', 'Fluss 集群'],
          ].map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-4 text-sm">
              <span className="shrink-0 text-muted-foreground">{label}</span>
              <span className="min-w-0 break-words text-right font-semibold text-slate-700">{value}</span>
            </div>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button size="sm" disabled={!selectedCluster} onClick={() => selectedCluster && openEditCluster(selectedCluster)}>编辑</Button>
          <Button size="sm" variant="ghost" disabled={!selectedCluster} onClick={() => selectedCluster && setPendingDeleteCluster(selectedCluster)}>删除</Button>
        </div>
      </div>

      <FlussClusterFormModal disabled={saving} form={clusterForm} onFormChange={setClusterForm} onOpenChange={setClusterCreateOpen} onSubmit={handleCreateCluster} open={clusterCreateOpen} submitLabel="添加" title="添加 Fluss 集群" />
      <FlussClusterFormModal
        disabled={saving}
        form={clusterForm}
        onFormChange={setClusterForm}
        onOpenChange={(open) => {
          if (!open) setEditingCluster(null);
        }}
        onSubmit={handleUpdateCluster}
        open={Boolean(editingCluster)}
        submitLabel="保存"
        title={`编辑 ${editingCluster?.clusterName ?? ''}`}
      />
      <FlussTopicFormModal disabled={saving} form={topicForm} onFormChange={setTopicForm} onOpenChange={setTopicCreateOpen} onSubmit={handleCreateTopic} open={topicCreateOpen} submitLabel="创建" title="创建 Fluss Topic" />
      <FlussTopicFormModal
        disabled={saving}
        form={topicForm}
        onFormChange={setTopicForm}
        onOpenChange={(open) => {
          if (!open) setEditingTopic(null);
        }}
        onSubmit={handleUpdateTopic}
        open={Boolean(editingTopic)}
        submitLabel="保存"
        title={`编辑 ${editingTopic?.topicName ?? ''}`}
      />
      <ConfirmModal confirmLabel="删除" description={`删除后将移除 Fluss 集群「${pendingDeleteCluster?.clusterName ?? ''}」。`} onClose={() => setPendingDeleteCluster(null)} onConfirm={handleDeleteCluster} open={Boolean(pendingDeleteCluster)} title="删除 Fluss 集群" tone="danger" />
      <ConfirmModal confirmLabel="删除" description={`删除后将移除 Fluss Topic「${pendingDeleteTopic?.topicName ?? ''}」。`} onClose={() => setPendingDeleteTopic(null)} onConfirm={handleDeleteTopic} open={Boolean(pendingDeleteTopic)} title="删除 Fluss Topic" tone="danger" />
    </div>
  );
}

function FlussClusterFormModal({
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
  form: FlussClusterRequest;
  onFormChange: (form: FlussClusterRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  return (
    <Modal disabled={disabled} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="集群名称" value={form.clusterName} onChange={(event) => onFormChange({ ...form, clusterName: event.target.value })} placeholder="fluss" />
        <Field label="默认库" value={form.defaultDatabase ?? ''} onChange={(event) => onFormChange({ ...form, defaultDatabase: event.target.value })} placeholder="default" />
        <div className="md:col-span-2">
          <Field label="Bootstrap Servers" value={form.bootstrapServers} onChange={(event) => onFormChange({ ...form, bootstrapServers: event.target.value })} placeholder="fluss:9123" />
        </div>
        <SelectField
          label="状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <div className="md:col-span-2">
          <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="Fluss 集群连接资源" />
        </div>
      </div>
    </Modal>
  );
}

function FlussTopicFormModal({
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
  form: FlussTopicRequest;
  onFormChange: (form: FlussTopicRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  return (
    <Modal disabled={disabled} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Topic 名称" value={form.topicName} onChange={(event) => onFormChange({ ...form, topicName: event.target.value })} placeholder="demo_user_events" />
        <Field label="Namespace" value={form.namespaceName ?? ''} onChange={(event) => onFormChange({ ...form, namespaceName: event.target.value })} placeholder="default" />
        <Field label="Bucket 数" type="number" value={form.bucketCount ?? 1} onChange={(event) => onFormChange({ ...form, bucketCount: Number(event.target.value) })} placeholder="12" />
        <Field label="副本数" type="number" value={form.replicationFactor ?? 1} onChange={(event) => onFormChange({ ...form, replicationFactor: Number(event.target.value) })} placeholder="1" />
        <SelectField
          label="状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          options={[
            { label: '已创建', value: 'CREATED' },
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <div className="md:col-span-2">
          <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="Fluss Topic 资源" />
        </div>
      </div>
    </Modal>
  );
}

type PaimonCatalogFormState = Omit<PaimonCatalogRequest, 'options'> & {
  advancedOptions: string;
  s3AccessKey: string;
  s3Endpoint: string;
  s3PathStyleAccess: string;
  s3SecretKey: string;
};

const emptyPaimonForm: PaimonCatalogFormState = {
  advancedOptions: '',
  catalogName: '',
  description: '',
  metastoreType: 'filesystem',
  s3AccessKey: '',
  s3Endpoint: '',
  s3PathStyleAccess: 'true',
  s3SecretKey: '',
  status: 'ACTIVE',
  warehouse: '',
};

function toPaimonForm(catalog: PaimonCatalogResponse): PaimonCatalogFormState {
  const options = parseJsonObject(catalog.options);
  const s3Endpoint = getStringOption(options, 's3.endpoint') || getStringOption(options, 'fs.s3a.endpoint');
  return {
    advancedOptions: catalog.options ?? '',
    catalogName: catalog.catalogName ?? '',
    description: catalog.description ?? '',
    metastoreType: catalog.metastoreType ?? 'filesystem',
    s3AccessKey: getStringOption(options, 's3.access-key') || getStringOption(options, 'fs.s3a.access.key'),
    s3Endpoint,
    s3PathStyleAccess: getStringOption(options, 's3.path.style.access') || 'true',
    s3SecretKey: getStringOption(options, 's3.secret-key') || getStringOption(options, 'fs.s3a.secret.key'),
    status: catalog.status ?? 'ACTIVE',
    warehouse: catalog.warehouse ?? '',
  };
}

function normalizePaimonForm(form: PaimonCatalogFormState): PaimonCatalogRequest {
  const options = parseJsonObject(form.advancedOptions);
  setStringOption(options, 's3.endpoint', form.s3Endpoint);
  setStringOption(options, 's3.access-key', form.s3AccessKey);
  setStringOption(options, 's3.secret-key', form.s3SecretKey);
  setStringOption(options, 's3.path.style.access', form.s3PathStyleAccess);
  return {
    catalogName: form.catalogName.trim(),
    description: form.description?.trim() || undefined,
    metastoreType: form.metastoreType || 'filesystem',
    options: Object.keys(options).length > 0 ? JSON.stringify(options, null, 2) : undefined,
    status: form.status || 'ACTIVE',
    warehouse: form.warehouse.trim(),
  };
}

function PaimonConnectionsPanel() {
  const hasToken = useAuthTokenState();
  const paimon = useListPaimonCatalogs(undefined, { query: { enabled: hasToken, refetchOnMount: 'always' } });
  const createCatalog = useCreatePaimonCatalog();
  const updateCatalog = useUpdatePaimonCatalog();
  const deleteCatalog = useDeletePaimonCatalog();
  const checkCatalog = useCheckPaimonCatalog();
  const rows = useMemo(() => paimon.data?.list ?? [], [paimon.data?.list]);
  const [keyword, setKeyword] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingCatalog, setEditingCatalog] = useState<PaimonCatalogResponse | null>(null);
  const [pendingDeleteCatalog, setPendingDeleteCatalog] = useState<PaimonCatalogResponse | null>(null);
  const [form, setForm] = useState<PaimonCatalogFormState>(emptyPaimonForm);
  const filteredRows = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return rows;
    return rows.filter((row) =>
      [row.catalogName, row.metastoreType, row.warehouse, getPaimonEndpoint(row.options), row.status]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [keyword, rows]);
  const selectedCatalog = filteredRows.find((row) => row.id === selectedId) ?? filteredRows[0];
  const saving = createCatalog.isPending || updateCatalog.isPending || deleteCatalog.isPending || checkCatalog.isPending;
  const metastoreTypes = useMemo(() => new Set(rows.map((row) => row.metastoreType).filter(Boolean)), [rows]);

  function resetForm() {
    setForm(emptyPaimonForm);
  }

  function openCreate() {
    resetForm();
    setCreateOpen(true);
  }

  function openEdit(catalog: PaimonCatalogResponse) {
    setForm(toPaimonForm(catalog));
    setEditingCatalog(catalog);
  }

  async function handleCreate() {
    try {
      await createCatalog.mutateAsync({ data: normalizePaimonForm(form) });
      toast.success(`Paimon Catalog「${form.catalogName}」已添加`);
      setCreateOpen(false);
      resetForm();
      await paimon.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Paimon Catalog 失败'));
    }
  }

  async function handleUpdate() {
    if (!editingCatalog?.id) return;
    try {
      await updateCatalog.mutateAsync({ id: editingCatalog.id, data: normalizePaimonForm(form) });
      toast.success(`Paimon Catalog「${form.catalogName}」已更新`);
      setEditingCatalog(null);
      resetForm();
      await paimon.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Paimon Catalog 失败'));
    }
  }

  async function handleDelete() {
    if (!pendingDeleteCatalog?.id) return;
    try {
      await deleteCatalog.mutateAsync({ id: pendingDeleteCatalog.id });
      toast.success(`Paimon Catalog「${pendingDeleteCatalog.catalogName}」已删除`);
      setPendingDeleteCatalog(null);
      if (selectedId === pendingDeleteCatalog.id) {
        setSelectedId(null);
      }
      await paimon.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Paimon Catalog 失败'));
    }
  }

  async function handleCheck() {
    if (!selectedCatalog?.id) return;
    try {
      const ok = await checkCatalog.mutateAsync({ id: selectedCatalog.id });
      if (ok) {
        toast.success(`Paimon Catalog「${selectedCatalog.catalogName}」S3 连通正常`);
        return;
      }
      toast.error(`Paimon Catalog「${selectedCatalog.catalogName}」S3 连通失败`);
    } catch (error) {
      toast.error(getErrorMessage(error, '检测 Paimon Catalog 失败'));
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-primary" />
            <h3 className="text-base font-bold text-foreground">Paimon Catalog</h3>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={!selectedCatalog || saving} onClick={handleCheck}>测试 S3</Button>
            <Button size="sm" variant="primary" onClick={openCreate}>添加 Paimon Catalog</Button>
          </div>
        </div>
        <div className="grid gap-3 border-b border-border-subtle p-5 md:grid-cols-3">
          {[
            ['Catalog', String(rows.length)],
            ['启用', String(rows.filter((row) => row.status === 'ACTIVE').length)],
            ['Metastore', String(metastoreTypes.size)],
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
              placeholder="搜索 Paimon Catalog"
              className="h-9 w-full rounded-lg border border-border-subtle bg-white pl-9 pr-3 text-sm font-medium outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[880px]">
            <div className="grid grid-cols-[1fr_0.8fr_1.4fr_1.5fr_6rem] bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
              <span>名称</span>
              <span>Metastore</span>
              <span>S3 Endpoint</span>
              <span>Warehouse</span>
              <span className="text-right">状态</span>
            </div>
            {filteredRows.length > 0 ? (
              filteredRows.map((row) => {
                const selected = selectedCatalog?.id === row.id;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSelectedId(row.id ?? null)}
                    className={cn(
                      'grid w-full grid-cols-[1fr_0.8fr_1.4fr_1.5fr_6rem] border-t border-border-subtle px-4 py-3 text-left text-sm transition-colors',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                  >
                    <span className="min-w-0 truncate font-bold text-slate-900">{row.catalogName}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.metastoreType}</span>
                    <span className="min-w-0 truncate text-slate-600">{getPaimonEndpoint(row.options) ?? '-'}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.warehouse}</span>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.status)} /></span>
                  </button>
                );
              })
            ) : (
              <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                {rows.length === 0 ? '暂无 Paimon Catalog，请添加真实连接。' : '没有匹配的 Catalog'}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="border border-border-subtle bg-white p-5">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">当前选择</div>
            <div className="mt-1 text-base font-bold text-foreground">{selectedCatalog?.catalogName ?? '-'}</div>
          </div>
          {selectedCatalog ? <ConnectionStatusBadge status={connectionStatusLabel(selectedCatalog.status)} /> : null}
        </div>
        <div className="mt-4 space-y-3">
          {[
            ['Metastore', selectedCatalog?.metastoreType ?? '-'],
            ['S3 Endpoint', getPaimonEndpoint(selectedCatalog?.options) ?? '-'],
            ['Warehouse', selectedCatalog?.warehouse ?? '-'],
            ['Access Key', getStringOption(parseJsonObject(selectedCatalog?.options), 's3.access-key') ? '已配置' : '-'],
            ['Path Style', getStringOption(parseJsonObject(selectedCatalog?.options), 's3.path.style.access') || '-'],
          ].map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-4 text-sm">
              <span className="shrink-0 text-muted-foreground">{label}</span>
              <span className="min-w-0 break-words text-right font-semibold text-slate-700">{value}</span>
            </div>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button size="sm" disabled={!selectedCatalog} onClick={() => selectedCatalog && openEdit(selectedCatalog)}>编辑</Button>
          <Button size="sm" variant="ghost" disabled={!selectedCatalog} onClick={() => selectedCatalog && setPendingDeleteCatalog(selectedCatalog)}>删除</Button>
        </div>
      </div>

      <PaimonFormModal
        disabled={saving}
        form={form}
        onFormChange={setForm}
        onOpenChange={setCreateOpen}
        onSubmit={handleCreate}
        open={createOpen}
        submitLabel="添加"
        title="添加 Paimon Catalog"
      />
      <PaimonFormModal
        disabled={saving}
        form={form}
        onFormChange={setForm}
        onOpenChange={(open) => {
          if (!open) setEditingCatalog(null);
        }}
        onSubmit={handleUpdate}
        open={Boolean(editingCatalog)}
        submitLabel="保存"
        title={`编辑 ${editingCatalog?.catalogName ?? ''}`}
      />
      <ConfirmModal
        confirmLabel="删除"
        description={`删除后将移除 Paimon Catalog「${pendingDeleteCatalog?.catalogName ?? ''}」。`}
        onClose={() => setPendingDeleteCatalog(null)}
        onConfirm={handleDelete}
        open={Boolean(pendingDeleteCatalog)}
        title="删除 Paimon Catalog"
        tone="danger"
      />
    </div>
  );
}

function PaimonFormModal({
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
  form: PaimonCatalogFormState;
  onFormChange: (form: PaimonCatalogFormState) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  return (
    <Modal disabled={disabled} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="Catalog 名称"
          value={form.catalogName}
          onChange={(event) => onFormChange({ ...form, catalogName: event.target.value })}
          placeholder="paimon"
        />
        <SelectField
          label="Metastore"
          value={form.metastoreType}
          onValueChange={(value) => onFormChange({ ...form, metastoreType: value })}
          options={[
            { label: 'filesystem', value: 'filesystem' },
            { label: 'hive', value: 'hive' },
            { label: 'jdbc', value: 'jdbc' },
            { label: 'rest', value: 'rest' },
          ]}
        />
        <div className="md:col-span-2">
          <Field
            label="Warehouse"
            value={form.warehouse}
            onChange={(event) => onFormChange({ ...form, warehouse: event.target.value })}
            placeholder="s3://rayflow-lake/paimon"
          />
        </div>
        <div className="md:col-span-2">
          <Field
            label="S3 Endpoint"
            value={form.s3Endpoint}
            onChange={(event) => onFormChange({ ...form, s3Endpoint: event.target.value })}
            placeholder="http://rustfs:9000"
          />
        </div>
        <Field
          label="S3 Access Key"
          value={form.s3AccessKey}
          onChange={(event) => onFormChange({ ...form, s3AccessKey: event.target.value })}
          placeholder="access key"
        />
        <Field
          label="S3 Secret Key"
          type="password"
          value={form.s3SecretKey}
          onChange={(event) => onFormChange({ ...form, s3SecretKey: event.target.value })}
          placeholder="secret key"
        />
        <SelectField
          label="Path Style Access"
          value={form.s3PathStyleAccess}
          onValueChange={(value) => onFormChange({ ...form, s3PathStyleAccess: value })}
          options={[
            { label: 'true', value: 'true' },
            { label: 'false', value: 'false' },
          ]}
        />
        <SelectField
          label="状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <div className="md:col-span-2">
          <Field
            label="描述"
            value={form.description ?? ''}
            onChange={(event) => onFormChange({ ...form, description: event.target.value })}
            placeholder="测试 Paimon Catalog"
          />
        </div>
        <div className="md:col-span-2">
          <Textarea
            className="min-h-32 resize-y font-mono text-[13px]"
            label="高级 Options(JSON)"
            value={form.advancedOptions}
            onChange={(event) => onFormChange({ ...form, advancedOptions: event.target.value })}
            placeholder={'{\n  "fs.s3a.connection.timeout": "600"\n}'}
            spellCheck={false}
          />
        </div>
      </div>
    </Modal>
  );
}

const emptyStarRocksForm: StarRocksConnectionRequest = {
  connectionName: '',
  defaultDatabase: 'default',
  feAddress: '',
  password: '',
  queryPort: 9030,
  status: 'ACTIVE',
  username: '',
};

function StarRocksConnectionsPanel() {
  const hasToken = useAuthTokenState();
  const starrocks = useListStarRocksConnections(undefined, { query: { enabled: hasToken, refetchOnMount: 'always' } });
  const createConnection = useCreateStarRocksConnection();
  const updateConnection = useUpdateStarRocksConnection();
  const deleteConnection = useDeleteStarRocksConnection();
  const checkConnection = useCheckStarRocksConnection();
  const rows = useMemo(() => starrocks.data?.list ?? [], [starrocks.data?.list]);
  const [keyword, setKeyword] = useState('');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingConnection, setEditingConnection] = useState<StarRocksConnectionResponse | null>(null);
  const [pendingDeleteConnection, setPendingDeleteConnection] = useState<StarRocksConnectionResponse | null>(null);
  const [form, setForm] = useState<StarRocksConnectionRequest>(emptyStarRocksForm);
  const filteredRows = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return rows;
    return rows.filter((row) =>
      [row.connectionName, row.feAddress, row.defaultDatabase, row.username, row.status]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword),
    );
  }, [keyword, rows]);
  const selectedConnection = filteredRows.find((row) => row.id === selectedId) ?? filteredRows[0];
  const saving = createConnection.isPending || updateConnection.isPending || deleteConnection.isPending || checkConnection.isPending;

  function resetForm() {
    setForm(emptyStarRocksForm);
  }

  function openCreate() {
    resetForm();
    setCreateOpen(true);
  }

  function openEdit(connection: StarRocksConnectionResponse) {
    setForm({
      connectionName: connection.connectionName ?? '',
      defaultDatabase: connection.defaultDatabase ?? 'default',
      feAddress: connection.feAddress ?? '',
      password: '',
      queryPort: connection.queryPort ?? 9030,
      status: connection.status ?? 'ACTIVE',
      username: connection.username ?? '',
    });
    setEditingConnection(connection);
  }

  async function handleCreate() {
    try {
      await createConnection.mutateAsync({ data: normalizeStarRocksForm(form) });
      toast.success(`StarRocks 连接「${form.connectionName}」已添加`);
      setCreateOpen(false);
      resetForm();
      await starrocks.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 StarRocks 连接失败'));
    }
  }

  async function handleUpdate() {
    if (!editingConnection?.id) return;
    try {
      await updateConnection.mutateAsync({ id: editingConnection.id, data: normalizeStarRocksForm(form) });
      toast.success(`StarRocks 连接「${form.connectionName}」已更新`);
      setEditingConnection(null);
      resetForm();
      await starrocks.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 StarRocks 连接失败'));
    }
  }

  async function handleDelete() {
    if (!pendingDeleteConnection?.id) return;
    try {
      await deleteConnection.mutateAsync({ id: pendingDeleteConnection.id });
      toast.success(`StarRocks 连接「${pendingDeleteConnection.connectionName}」已删除`);
      setPendingDeleteConnection(null);
      if (selectedId === pendingDeleteConnection.id) {
        setSelectedId(null);
      }
      await starrocks.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 StarRocks 连接失败'));
    }
  }

  async function handleCheck() {
    if (!selectedConnection?.id) return;
    try {
      const ok = await checkConnection.mutateAsync({ id: selectedConnection.id });
      if (ok) {
        toast.success(`StarRocks 连接「${selectedConnection.connectionName}」连通正常`);
        return;
      }
      toast.error(`StarRocks 连接「${selectedConnection.connectionName}」连通失败`);
    } catch (error) {
      toast.error(getErrorMessage(error, '检测 StarRocks 连接失败'));
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <DatabaseZap className="h-4 w-4 text-primary" />
            <h3 className="text-base font-bold text-foreground">StarRocks</h3>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={!selectedConnection || saving} onClick={handleCheck}>测试连接</Button>
            <Button size="sm" variant="primary" onClick={openCreate}>添加 StarRocks 连接</Button>
          </div>
        </div>
        <div className="grid gap-3 border-b border-border-subtle p-5 md:grid-cols-3">
          {[
            ['连接', String(rows.length)],
            ['启用', String(rows.filter((row) => row.status === 'ACTIVE').length)],
            ['默认端口', '9030'],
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
              placeholder="搜索 StarRocks 连接"
              className="h-9 w-full rounded-lg border border-border-subtle bg-white pl-9 pr-3 text-sm font-medium outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[760px]">
            <div className="grid grid-cols-5 bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
              <span>名称</span>
              <span>FE 地址</span>
              <span>端口</span>
              <span>默认库</span>
              <span className="text-right">状态</span>
            </div>
            {filteredRows.length > 0 ? (
              filteredRows.map((row) => {
                const selected = selectedConnection?.id === row.id;
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setSelectedId(row.id ?? null)}
                    className={cn(
                      'grid w-full grid-cols-5 border-t border-border-subtle px-4 py-3 text-left text-sm transition-colors',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                  >
                    <span className="min-w-0 truncate font-bold text-slate-900">{row.connectionName}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.feAddress}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.queryPort}</span>
                    <span className="min-w-0 truncate text-slate-600">{row.defaultDatabase}</span>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.status)} /></span>
                  </button>
                );
              })
            ) : (
              <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                {rows.length === 0 ? '暂无 StarRocks 连接，请添加真实连接。' : '没有匹配的连接'}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="border border-border-subtle bg-white p-5">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">当前选择</div>
            <div className="mt-1 text-base font-bold text-foreground">{selectedConnection?.connectionName ?? '-'}</div>
          </div>
          {selectedConnection ? <ConnectionStatusBadge status={connectionStatusLabel(selectedConnection.status)} /> : null}
        </div>
        <div className="mt-4 space-y-3">
          {[
            ['FE 地址', selectedConnection?.feAddress ?? '-'],
            ['查询端口', String(selectedConnection?.queryPort ?? '-')],
            ['用户名', selectedConnection?.username ?? '-'],
            ['默认库', selectedConnection?.defaultDatabase ?? '-'],
            ['连接类型', 'StarRocks FE'],
          ].map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-4 text-sm">
              <span className="shrink-0 text-muted-foreground">{label}</span>
              <span className="min-w-0 break-words text-right font-semibold text-slate-700">{value}</span>
            </div>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button size="sm" disabled={!selectedConnection} onClick={() => selectedConnection && openEdit(selectedConnection)}>编辑</Button>
          <Button size="sm" variant="ghost" disabled={!selectedConnection} onClick={() => selectedConnection && setPendingDeleteConnection(selectedConnection)}>删除</Button>
        </div>
      </div>

      <StarRocksFormModal
        form={form}
        onFormChange={setForm}
        onOpenChange={setCreateOpen}
        onSubmit={handleCreate}
        open={createOpen}
        submitLabel="添加"
        title="添加 StarRocks 连接"
        disabled={saving}
      />
      <StarRocksFormModal
        form={form}
        onFormChange={setForm}
        onOpenChange={(open) => {
          if (!open) setEditingConnection(null);
        }}
        onSubmit={handleUpdate}
        open={Boolean(editingConnection)}
        submitLabel="保存"
        title={`编辑 ${editingConnection?.connectionName ?? ''}`}
        disabled={saving}
      />
      <ConfirmModal
        confirmLabel="删除"
        description={`删除后将移除 StarRocks 连接「${pendingDeleteConnection?.connectionName ?? ''}」。`}
        onClose={() => setPendingDeleteConnection(null)}
        onConfirm={handleDelete}
        open={Boolean(pendingDeleteConnection)}
        title="删除 StarRocks 连接"
        tone="danger"
      />
    </div>
  );
}

function normalizeStarRocksForm(form: StarRocksConnectionRequest): StarRocksConnectionRequest {
  return {
    connectionName: form.connectionName.trim(),
    defaultDatabase: form.defaultDatabase?.trim() || 'default',
    description: form.description?.trim() || undefined,
    feAddress: form.feAddress.trim(),
    password: form.password?.trim() || undefined,
    queryPort: Number(form.queryPort) || 9030,
    status: form.status || 'ACTIVE',
    username: form.username.trim(),
  };
}

function StarRocksFormModal({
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
  form: StarRocksConnectionRequest;
  onFormChange: (form: StarRocksConnectionRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  return (
    <Modal disabled={disabled} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="连接名称"
          value={form.connectionName}
          onChange={(event) => onFormChange({ ...form, connectionName: event.target.value })}
          placeholder="starrocks"
        />
        <Field
          label="FE 地址"
          value={form.feAddress}
          onChange={(event) => onFormChange({ ...form, feAddress: event.target.value })}
          placeholder="192.168.103.201"
        />
        <Field
          label="查询端口"
          type="number"
          value={form.queryPort}
          onChange={(event) => onFormChange({ ...form, queryPort: Number(event.target.value) })}
          placeholder="9030"
        />
        <Field
          label="默认库"
          value={form.defaultDatabase}
          onChange={(event) => onFormChange({ ...form, defaultDatabase: event.target.value })}
          placeholder="default"
        />
        <Field
          label="用户名"
          value={form.username}
          onChange={(event) => onFormChange({ ...form, username: event.target.value })}
          placeholder="root"
        />
        <Field
          label="密码"
          type="password"
          value={form.password ?? ''}
          onChange={(event) => onFormChange({ ...form, password: event.target.value })}
          placeholder="留空则编辑时保留原密码"
        />
        <div className="md:col-span-2">
          <Field
            label="描述"
            value={form.description ?? ''}
            onChange={(event) => onFormChange({ ...form, description: event.target.value })}
            placeholder="用于数据资源浏览和预览查询"
          />
        </div>
      </div>
    </Modal>
  );
}

function ConnectionStatusBadge({ status }: { status: string }) {
  const active = status === '健康';
  const inactive = status === '停用';
  const unreachable = status === '不可用' || status === 'UNREACHABLE';
  return (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-[11px] font-bold ring-1',
        active
          ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
          : inactive
            ? 'bg-slate-100 text-slate-600 ring-slate-200'
            : unreachable
              ? 'bg-rose-50 text-rose-700 ring-rose-200'
              : 'bg-amber-50 text-amber-700 ring-amber-200',
      )}
    >
      {status}
    </span>
  );
}
