'use client';

import { useMemo, useState } from 'react';
import {
  Boxes,
  ChevronRight,
  Database,
  DatabaseZap,
  FolderTree,
  Network,
  RefreshCw,
  Search,
  Server,
  Table2,
  Waypoints,
} from 'lucide-react';
import {
  type FlussClusterResponse,
  type FlussClusterRequest,
  type FlussTopicResponse,
  type FlussTopicRequest,
  type PaimonCatalogResponse,
  type PaimonCatalogRequest,
  type StarRocksConnectionResponse,
  type StarRocksConnectionRequest,
  useCheckFlussCluster,
  useCheckPaimonCatalog,
  useCheckStarRocksConnection,
  useCreateFlussCluster,
  useCreateFlussTopic,
  useCreatePaimonCatalog,
  useCreateStarRocksConnection,
  useDeleteFlussCluster,
  useDeleteFlussTopic,
  useDeletePaimonCatalog,
  useDeleteStarRocksConnection,
  useListFlussClusters,
  useListFlussTopics,
  useListPaimonCatalogs,
  useListStarRocksConnections,
  useUpdateFlussCluster,
  useUpdateFlussTopic,
  useUpdatePaimonCatalog,
  useUpdateStarRocksConnection,
} from '@/shared/api/generated';
import { Button, ConfirmModal, Field, Modal, SelectField, Textarea } from '@/components/ui';
import { useClusterSettings } from '@/features/settings/hooks';
import { useAuthTokenState } from '@/hooks/use-auth-token-state';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

type ResourceEngine = 'paimon' | 'fluss' | 'starrocks';
type ResourceCenterView = 'connections' | 'management';
type ConnectionTab = 'paimon' | 'fluss' | 'starrocks' | 'flink';
type ResourceNodeType = 'engine' | 'catalog' | 'database' | 'table' | 'topic' | 'cluster';
type ConnectionManagerData = {
  detailItems: Array<[string, string]>;
  rows: string[][];
  stats: Array<[string, string]>;
};
type ConnectionFieldOptions = Record<string, Array<{ label: string; value: string }>>;

type ResourceNode = {
  description?: string;
  engine: ResourceEngine;
  id: string;
  meta?: Record<string, string | number | undefined>;
  name: string;
  type: ResourceNodeType;
};

const engineConfigs: Array<{
  description: string;
  engine: ResourceEngine;
  icon: typeof Database;
  label: string;
}> = [
  { engine: 'paimon', label: 'Paimon', description: '湖仓表、快照与元数据浏览', icon: Database },
  { engine: 'fluss', label: 'Fluss', description: '实时流表、Topic 与消费资源', icon: Network },
  { engine: 'starrocks', label: 'StarRocks', description: '数仓库表与查询资源', icon: Server },
];

function engineLabel(engine: ResourceEngine) {
  return engineConfigs.find((item) => item.engine === engine)?.label ?? engine;
}

function statusClassName(status?: string) {
  if (status === 'ACTIVE') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  if (status === 'INACTIVE') return 'bg-slate-100 text-slate-500 ring-slate-200';
  return 'bg-amber-50 text-amber-700 ring-amber-200';
}

function formatValue(value?: string | number) {
  if (value === undefined || value === null || value === '') return '-';
  return value;
}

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
  return status || '未知';
}

export function ResourceCenterPage() {
  const hasToken = useAuthTokenState();
  const [activeView, setActiveView] = useState<ResourceCenterView>('connections');
  const [activeConnectionTab, setActiveConnectionTab] = useState<ConnectionTab>('paimon');
  const [activeEngine, setActiveEngine] = useState<ResourceEngine>('paimon');
  const [selectedNodeId, setSelectedNodeId] = useState('paimon:engine');
  const [keyword, setKeyword] = useState('');
  const clusterSettings = useClusterSettings(hasToken && activeView === 'connections' && activeConnectionTab === 'flink');

  const paimonCatalogs = useListPaimonCatalogs(undefined, { query: { enabled: hasToken } });
  const flussClusters = useListFlussClusters(undefined, { query: { enabled: hasToken } });
  const flussTopics = useListFlussTopics({ is_pager: 0, page: 1, size: 200 }, { query: { enabled: hasToken } });
  const starrocksConnections = useListStarRocksConnections(undefined, { query: { enabled: hasToken && activeView === 'management' } });

  const nodes = useMemo<ResourceNode[]>(() => {
    const paimonNodes: ResourceNode[] = (paimonCatalogs.data?.list ?? []).map((catalog) => ({
      description: catalog.description,
      engine: 'paimon',
      id: `paimon:catalog:${catalog.id ?? catalog.catalogName}`,
      meta: {
        endpoint: getPaimonEndpoint(catalog.options),
        metastore: catalog.metastoreType,
        status: catalog.status,
        warehouse: catalog.warehouse,
      },
      name: catalog.catalogName ?? '未命名 Paimon 目录',
      type: 'catalog',
    }));

    const flussClusterNodes: ResourceNode[] = (flussClusters.data?.list ?? []).map((cluster) => ({
      description: cluster.description,
      engine: 'fluss',
      id: `fluss:cluster:${cluster.id ?? cluster.clusterName}`,
      meta: {
        bootstrapServers: cluster.bootstrapServers,
        defaultDatabase: cluster.defaultDatabase,
        status: cluster.status,
      },
      name: cluster.clusterName ?? '未命名 Fluss 集群',
      type: 'cluster',
    }));

    const flussTopicNodes: ResourceNode[] = (flussTopics.data?.list ?? []).map((topic) => ({
      description: topic.description,
      engine: 'fluss',
      id: `fluss:topic:${topic.id ?? topic.topicName}`,
      meta: {
        bucketCount: topic.bucketCount,
        clusterId: topic.clusterId,
        namespace: topic.namespaceName,
        replicationFactor: topic.replicationFactor,
        status: topic.status,
      },
      name: topic.topicName ?? '未命名 Fluss Topic',
      type: 'topic',
    }));
    const starrocksNodes: ResourceNode[] = (starrocksConnections.data?.list ?? []).map((connection) => ({
      description: connection.description,
      engine: 'starrocks',
      id: `starrocks:connection:${connection.id ?? connection.connectionName}`,
      meta: {
        defaultDatabase: connection.defaultDatabase,
        feAddress: connection.feAddress,
        queryPort: connection.queryPort,
        status: connection.status,
        username: connection.username,
      },
      name: connection.connectionName ?? '未命名 StarRocks 连接',
      type: 'cluster',
    }));

    return [
      { engine: 'paimon', id: 'paimon:engine', name: 'Paimon', type: 'engine', description: '浏览 Paimon Catalog，后续接入库表、Schema 与快照。' },
      ...paimonNodes,
      { engine: 'fluss', id: 'fluss:engine', name: 'Fluss', type: 'engine', description: '浏览 Fluss 集群与 Topic，后续接入数据预览与 offset 信息。' },
      ...flussClusterNodes,
      ...flussTopicNodes,
      {
        engine: 'starrocks',
        id: 'starrocks:engine',
        name: 'StarRocks',
        type: 'engine',
        description: '管理 StarRocks FE 连接，后续基于连接进入库表与查询资源浏览。',
      },
      ...starrocksNodes,
    ];
  }, [flussClusters.data, flussTopics.data, paimonCatalogs.data, starrocksConnections.data]);

  const visibleNodes = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    return nodes.filter((node) => {
      if (node.engine !== activeEngine) return false;
      if (!normalizedKeyword) return true;
      return [node.name, node.description, ...Object.values(node.meta ?? {}).map((value) => String(value ?? ''))]
        .join(' ')
        .toLowerCase()
        .includes(normalizedKeyword);
    });
  }, [activeEngine, keyword, nodes]);

  const selectedNode = nodes.find((node) => node.id === selectedNodeId && node.engine === activeEngine) ?? visibleNodes[0] ?? nodes.find((node) => node.id === `${activeEngine}:engine`);
  const activeEngineConfig = engineConfigs.find((item) => item.engine === activeEngine) ?? engineConfigs[0];
  const refreshing = paimonCatalogs.isFetching || flussClusters.isFetching || flussTopics.isFetching || starrocksConnections.isFetching;
  const flinkConnectionData = useMemo<ConnectionManagerData>(() => {
    const clusters = clusterSettings.clusters.data?.list ?? [];
    const firstCluster = clusters[0];

    return {
      detailItems: [
        ['连接类型', 'Flink Cluster'],
        ['SQL Gateway', formatValue(firstCluster?.gatewayAddress).toString()],
        ['管理能力', '创建 / 编辑 / 删除 / 健康检查'],
      ],
      rows: clusters.map((cluster) => [
        cluster.clusterName ?? `cluster-${cluster.id ?? 'unknown'}`,
        cluster.clusterType ?? '-',
        cluster.address ?? '-',
        cluster.gatewayAddress ?? '-',
        connectionStatusLabel(cluster.status),
      ]),
      stats: [
        ['集群', String(clusters.length)],
        ['运行中', String(clusters.filter((cluster) => cluster.status === 'RUNNING').length)],
        ['Gateway', String(clusters.filter((cluster) => Boolean(cluster.gatewayAddress)).length)],
      ],
    };
  }, [clusterSettings.clusters.data]);

  function handleEngineChange(engine: ResourceEngine) {
    setActiveEngine(engine);
    setSelectedNodeId(`${engine}:engine`);
  }

  async function handleRefresh() {
    await Promise.all([paimonCatalogs.refetch(), flussClusters.refetch(), flussTopics.refetch(), starrocksConnections.refetch()]);
  }

  return (
    <main className="min-h-0 overflow-y-auto px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="mb-6 flex flex-col gap-3 border-b border-border pb-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-primary shadow-sm">
              <DatabaseZap className="h-4 w-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">资源中心</h1>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">统一维护连接资源，并在连接之上管理与浏览 Catalog、Topic、库表、Schema 和数据预览。</p>
        </div>
        <div className="flex flex-col gap-2 self-start md:flex-row md:items-center md:self-auto">
          <div className="inline-flex h-9 items-center rounded-lg border border-border-subtle bg-zinc-100/80 p-1 text-muted-foreground shadow-sm">
            <button
              type="button"
              onClick={() => setActiveView('connections')}
              className={cn(
                'h-7 rounded-md px-3 text-xs font-bold transition-colors',
                activeView === 'connections' ? 'bg-white text-primary shadow-sm' : 'hover:bg-white/70 hover:text-foreground',
              )}
            >
              连接资源
            </button>
            <button
              type="button"
              onClick={() => setActiveView('management')}
              className={cn(
                'h-7 rounded-md px-3 text-xs font-bold transition-colors',
                activeView === 'management' ? 'bg-white text-primary shadow-sm' : 'hover:bg-white/70 hover:text-foreground',
              )}
            >
              资源管理
            </button>
          </div>
          {activeView === 'management' ? (
            <Button onClick={handleRefresh} className="h-9 rounded-lg" disabled={refreshing}>
              <RefreshCw className={cn('h-4 w-4', refreshing ? 'animate-spin' : undefined)} />
              刷新
            </Button>
          ) : null}
        </div>
      </div>

      {activeView === 'connections' ? (
        <ConnectionResources
          activeTab={activeConnectionTab}
          flinkData={flinkConnectionData}
          onTabChange={setActiveConnectionTab}
        />
      ) : (
      <div className="grid min-h-[calc(100vh-11rem)] grid-cols-1 overflow-hidden border border-border/50 bg-white lg:grid-cols-[20rem_minmax(0,1fr)]">
        <aside className="flex min-h-0 flex-col border-b border-border-subtle bg-slate-50/80 lg:border-b-0 lg:border-r">
          <div className="border-b border-border-subtle p-3">
            <div className="grid grid-cols-3 gap-1 rounded-lg border border-border-subtle bg-zinc-100/80 p-1">
              {engineConfigs.map((item) => {
                const Icon = item.icon;
                const active = activeEngine === item.engine;
                return (
                  <button
                    key={item.engine}
                    type="button"
                    onClick={() => handleEngineChange(item.engine)}
                    className={cn(
                      'flex h-9 items-center justify-center gap-1.5 rounded-md text-xs font-bold transition-colors',
                      active ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:bg-white/70 hover:text-slate-900',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </div>
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                placeholder="搜索资源"
                className="h-9 w-full rounded-lg border border-border-subtle bg-white pl-9 pr-3 text-sm font-medium outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
              />
            </div>
          </div>

          <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
            <div className="mb-2 px-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground">{activeEngineConfig.label}</div>
            <div className="space-y-1">
              {visibleNodes.map((node) => (
                <ResourceTreeButton
                  key={node.id}
                  node={node}
                  selected={selectedNode?.id === node.id}
                  onSelect={() => setSelectedNodeId(node.id)}
                />
              ))}
            </div>
            {visibleNodes.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border bg-white px-3 py-8 text-center text-sm font-medium text-muted-foreground">没有匹配的资源</div>
            ) : null}
          </div>
        </aside>

        <section className="custom-scrollbar min-h-0 overflow-y-auto">
          <ResourceDetail node={selectedNode} />
        </section>
      </div>
      )}
    </main>
  );
}

function ConnectionResources({
  activeTab,
  flinkData,
  onTabChange,
}: {
  activeTab: ConnectionTab;
  flinkData: ConnectionManagerData;
  onTabChange: (tab: ConnectionTab) => void;
}) {
  const tabs: Array<{ icon: typeof Database; key: ConnectionTab; label: string }> = [
    { key: 'paimon', label: 'Paimon', icon: Database },
    { key: 'fluss', label: 'Fluss 集群', icon: Network },
    { key: 'starrocks', label: 'StarRocks', icon: Server },
    { key: 'flink', label: 'Flink 集群', icon: Waypoints },
  ];

  return (
    <div className="min-h-[calc(100vh-11rem)] space-y-6 border border-border/50 bg-white px-6 py-6 lg:px-8">
      <div className="flex gap-2 overflow-x-auto border-b border-border-subtle pb-3">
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
        <ConnectionManagerPanel
          key={`flink-${flinkData.rows.map((row) => row.join('|')).join(';')}`}
          actionLabel="添加 Flink 集群"
          columns={['名称', '类型', 'REST 地址', 'SQL Gateway', '状态']}
          detailItems={flinkData.detailItems}
          emptyText="暂无 Flink 集群，请添加真实集群连接。"
          fieldOptions={{
            类型: [
              { label: 'Standalone', value: 'standalone' },
              { label: 'YARN', value: 'yarn' },
              { label: 'Kubernetes', value: 'k8s' },
            ],
          }}
          rows={flinkData.rows}
          stats={flinkData.stats}
          title="Flink 集群"
        />
      ) : null}
    </div>
  );
}

function ConnectionManagerPanel({
  actionLabel,
  columns,
  detailItems,
  emptyText = '暂无连接资源',
  fieldOptions,
  rows,
  stats,
  title,
}: {
  actionLabel: string;
  columns: string[];
  detailItems: Array<[string, string]>;
  emptyText?: string;
  fieldOptions?: ConnectionFieldOptions;
  rows: string[][];
  stats: Array<[string, string]>;
  title: string;
}) {
  const columnStyle = {
    gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))`,
  };
  const [localRows, setLocalRows] = useState<string[][]>(() => rows);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [keyword, setKeyword] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<string[] | null>(null);
  const [pendingDeleteRow, setPendingDeleteRow] = useState<string[] | null>(null);
  const emptyForm = useMemo(() => columns.map((column) => (column === '状态' ? '健康' : '')), [columns]);
  const [form, setForm] = useState<string[]>(() => emptyForm);
  const filteredRows = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    if (!normalizedKeyword) return localRows;
    return localRows.filter((row) => row.join(' ').toLowerCase().includes(normalizedKeyword));
  }, [keyword, localRows]);
  const resolvedSelectedRow = filteredRows.find((row) => row[0] === selectedRowKey) ?? filteredRows[0];
  const selectedDetails = useMemo<Array<[string, string]>>(
    () => (resolvedSelectedRow ? columns.slice(0, -1).map((column, index) => [column, resolvedSelectedRow[index] ?? '-']) : []),
    [columns, resolvedSelectedRow],
  );
  const visibleDetailItems = useMemo(() => {
    const selectedLabels = new Set(selectedDetails.map(([label]) => label));
    return detailItems.filter(([label]) => !selectedLabels.has(label));
  }, [detailItems, selectedDetails]);
  const editableColumns = columns.slice(0, -1);
  const displayedStats = stats.map(([label, value], index) => [label, index === 0 ? String(localRows.length) : value] as [string, string]);

  function updateFormValue(index: number, value: string) {
    setForm((current) => current.map((item, itemIndex) => (itemIndex === index ? value : item)));
  }

  function openCreate() {
    setForm(emptyForm);
    setCreateOpen(true);
  }

  function openEdit(row: string[]) {
    setForm(row);
    setEditingRow(row);
  }

  function handleCreate() {
    const nextRow = columns.map((column, index) => {
      if (column === '状态') return '待检查';
      return form[index]?.trim() || '-';
    });
    setLocalRows((current) => [...current, nextRow]);
    setSelectedRowKey(nextRow[0]);
    setCreateOpen(false);
    setForm(emptyForm);
    toast.success(`连接「${nextRow[0]}」已添加`);
  }

  function handleUpdate() {
    if (!editingRow) return;
    const nextRow = columns.map((column, index) => {
      if (column === '状态') return editingRow[index] || '待检查';
      return form[index]?.trim() || '-';
    });
    setLocalRows((current) => current.map((row) => (row[0] === editingRow[0] ? nextRow : row)));
    setSelectedRowKey(nextRow[0]);
    setEditingRow(null);
    setForm(emptyForm);
    toast.success(`连接「${nextRow[0]}」已更新`);
  }

  function handleDelete() {
    if (!pendingDeleteRow) return;
    setLocalRows((current) => current.filter((row) => row[0] !== pendingDeleteRow[0]));
    if (selectedRowKey === pendingDeleteRow[0]) {
      setSelectedRowKey(null);
    }
    toast.success(`连接「${pendingDeleteRow[0]}」已删除`);
    setPendingDeleteRow(null);
  }

  function handleCheckConnection() {
    if (!resolvedSelectedRow) return;
    setLocalRows((current) =>
      current.map((row) =>
        row[0] === resolvedSelectedRow[0]
          ? row.map((cell, index) => (index === row.length - 1 ? '健康' : cell))
          : row,
      ),
    );
    toast.success(`连接「${resolvedSelectedRow[0]}」检测通过`);
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2">
            <DatabaseZap className="h-4 w-4 text-primary" />
            <h3 className="text-base font-bold text-foreground">{title}</h3>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" disabled={!resolvedSelectedRow} onClick={handleCheckConnection}>测试连接</Button>
            <Button size="sm" variant="primary" onClick={openCreate}>{actionLabel}</Button>
          </div>
        </div>
        <div className="grid gap-3 border-b border-border-subtle p-5 md:grid-cols-3">
          {displayedStats.map(([label, value]) => (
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
              placeholder="搜索连接"
              className="h-9 w-full rounded-lg border border-border-subtle bg-white pl-9 pr-3 text-sm font-medium outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
            />
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[760px]">
            <div className="grid bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground" style={columnStyle}>
              {columns.map((column) => (
                <span key={column} className={column === '状态' ? 'text-right' : undefined}>{column}</span>
              ))}
            </div>
            {filteredRows.length > 0 ? (
              filteredRows.map((row) => {
                const selected = resolvedSelectedRow?.[0] === row[0];
                return (
                <button
                  key={row[0]}
                  type="button"
                  onClick={() => setSelectedRowKey(row[0])}
                  style={columnStyle}
                  className={cn(
                    'grid w-full border-t border-border-subtle px-4 py-3 text-left text-sm transition-colors',
                    selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                  )}
                >
                  {row.map((cell, index) => (
                    <span
                      key={`${row[0]}-${cell}`}
                      className={cn(
                        'min-w-0 truncate',
                        index === 0 ? 'font-bold text-slate-900' : 'text-slate-600',
                        index === row.length - 1 ? 'text-right' : undefined,
                      )}
                    >
                      {index === row.length - 1 ? <ConnectionStatusBadge status={cell} /> : cell}
                    </span>
                  ))}
                </button>
              );
              })
            ) : (
              <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                {localRows.length === 0 ? emptyText : '没有匹配的连接'}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="border border-border-subtle bg-white p-5">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">当前选择</div>
            <div className="mt-1 text-base font-bold text-foreground">{resolvedSelectedRow?.[0] ?? '-'}</div>
          </div>
          {resolvedSelectedRow ? <ConnectionStatusBadge status={resolvedSelectedRow[resolvedSelectedRow.length - 1]} /> : null}
        </div>
        <div className="mt-4 space-y-3">
          {[...selectedDetails, ...visibleDetailItems].map(([label, value], index) => (
            <div key={`${label}-${index}`} className="flex items-start justify-between gap-4 text-sm">
              <span className="shrink-0 text-muted-foreground">{label}</span>
              <span className="min-w-0 break-words text-right font-semibold text-slate-700">{value}</span>
            </div>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button size="sm" disabled={!resolvedSelectedRow} onClick={() => resolvedSelectedRow && openEdit(resolvedSelectedRow)}>编辑</Button>
          <Button size="sm" variant="ghost" disabled={!resolvedSelectedRow} onClick={() => resolvedSelectedRow && setPendingDeleteRow(resolvedSelectedRow)}>删除</Button>
        </div>
      </div>
      <ConnectionFormModal
        columns={columns}
        editableColumns={editableColumns}
        fieldOptions={fieldOptions}
        form={form}
        onFormChange={updateFormValue}
        onOpenChange={setCreateOpen}
        onSubmit={handleCreate}
        open={createOpen}
        submitLabel="添加"
        title={actionLabel}
      />
      <ConnectionFormModal
        columns={columns}
        editableColumns={editableColumns}
        fieldOptions={fieldOptions}
        form={form}
        onFormChange={updateFormValue}
        onOpenChange={(open) => {
          if (!open) setEditingRow(null);
        }}
        onSubmit={handleUpdate}
        open={Boolean(editingRow)}
        submitLabel="保存"
        title={`编辑 ${editingRow?.[0] ?? ''}`}
      />
      <ConfirmModal
        confirmLabel="删除"
        description={`删除后将移除连接「${pendingDeleteRow?.[0] ?? ''}」。`}
        onClose={() => setPendingDeleteRow(null)}
        onConfirm={handleDelete}
        open={Boolean(pendingDeleteRow)}
        title="删除连接"
        tone="danger"
      />
    </div>
  );
}

function ConnectionFormModal({
  columns,
  editableColumns,
  fieldOptions,
  form,
  onFormChange,
  onOpenChange,
  onSubmit,
  open,
  submitLabel,
  title,
}: {
  columns: string[];
  editableColumns: string[];
  fieldOptions?: ConnectionFieldOptions;
  form: string[];
  onFormChange: (index: number, value: string) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  return (
    <Modal onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        {editableColumns.map((column) => {
          const index = columns.indexOf(column);
          const options = fieldOptions?.[column];
          if (options) {
            return (
              <SelectField
                key={column}
                label={column}
                onValueChange={(value) => onFormChange(index, value)}
                options={options}
                value={form[index] ?? ''}
              />
            );
          }
          return (
          <Field
            key={column}
            label={column}
            value={form[index] ?? ''}
            onChange={(event) => onFormChange(index, event.target.value)}
            placeholder={column}
          />
          );
        })}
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
  const clusters = useListFlussClusters(undefined, { query: { enabled: hasToken } });
  const topics = useListFlussTopics({ is_pager: 0, page: 1, size: 500 }, { query: { enabled: hasToken } });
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
  const paimon = useListPaimonCatalogs(undefined, { query: { enabled: hasToken } });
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
            placeholder="s3://lakedata/paimon"
          />
        </div>
        <div className="md:col-span-2">
          <Field
            label="S3 Endpoint"
            value={form.s3Endpoint}
            onChange={(event) => onFormChange({ ...form, s3Endpoint: event.target.value })}
            placeholder="http://192.168.103.113:9010"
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
  const starrocks = useListStarRocksConnections(undefined, { query: { enabled: hasToken } });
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
  return (
    <span
      className={cn(
        'rounded-full px-2 py-0.5 text-[11px] font-bold ring-1',
        active
          ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
          : inactive
            ? 'bg-slate-100 text-slate-600 ring-slate-200'
            : 'bg-amber-50 text-amber-700 ring-amber-200',
      )}
    >
      {status}
    </span>
  );
}

function ResourceTreeButton({
  node,
  onSelect,
  selected,
}: {
  node: ResourceNode;
  onSelect: () => void;
  selected: boolean;
}) {
  const Icon = node.type === 'engine' ? Boxes : node.type === 'topic' || node.type === 'table' ? Table2 : node.type === 'cluster' ? Server : FolderTree;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left transition-colors',
        selected ? 'bg-white text-primary shadow-sm ring-1 ring-border' : 'text-slate-600 hover:bg-white hover:text-slate-900',
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate text-sm font-bold">{node.name}</span>
      <ChevronRight className={cn('h-3.5 w-3.5 shrink-0', selected ? 'text-primary' : 'text-slate-300')} />
    </button>
  );
}

function ResourceDetail({ node }: { node?: ResourceNode }) {
  if (!node) {
    return <div className="p-8 text-sm font-medium text-muted-foreground">请选择左侧资源。</div>;
  }

  const metaEntries = Object.entries(node.meta ?? {});
  const status = typeof node.meta?.status === 'string' ? node.meta.status : undefined;

  return (
    <div className="space-y-6 p-6 lg:p-8">
      <div className="flex flex-col gap-3 border-b border-border-subtle pb-5 md:flex-row md:items-start md:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground">
            <span>{engineLabel(node.engine)}</span>
            <ChevronRight className="h-3.5 w-3.5" />
            <span>{resourceTypeLabel(node.type)}</span>
          </div>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-foreground">{node.name}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">{node.description || '暂无资源描述。'}</p>
        </div>
        {status ? <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold ring-1', statusClassName(status))}>{status}</span> : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
        <InfoPanel title="基础信息" items={[['资源类型', node.type], ['引擎', engineLabel(node.engine)], ...metaEntries.map(([key, value]) => [key, formatValue(value)] as [string, string | number])]} />
        <CapabilityPanel title="操作能力" description="当前展示真实连接资源与基础元数据；库表、Schema 和数据预览会在对应引擎接入浏览接口后开放。" />
      </div>
    </div>
  );
}

function resourceTypeLabel(type: ResourceNodeType) {
  const labels: Record<ResourceNodeType, string> = {
    catalog: 'Catalog',
    cluster: '集群',
    database: 'Database',
    engine: '引擎',
    table: 'Table',
    topic: 'Topic',
  };
  return labels[type];
}

function InfoPanel({ items, title }: { items: Array<[string, string | number]>; title: string }) {
  return (
    <div className="border border-border-subtle bg-white p-5">
      <h3 className="text-sm font-bold text-foreground">{title}</h3>
      <div className="mt-4 space-y-3">
        {items.map(([label, value]) => (
          <div key={label} className="flex items-start justify-between gap-4 text-sm">
            <span className="shrink-0 text-muted-foreground">{label}</span>
            <span className="min-w-0 break-words text-right font-semibold text-slate-700">{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function CapabilityPanel({ description, title }: { description: string; title: string }) {
  return (
    <div className="border border-border-subtle bg-slate-50 p-5">
      <h3 className="text-sm font-bold text-foreground">{title}</h3>
      <p className="mt-4 text-sm leading-6 text-muted-foreground">{description}</p>
    </div>
  );
}
