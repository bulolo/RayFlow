'use client';

import { useCallback, useEffect, useEffectEvent, useMemo, useState } from 'react';
import { Activity, ChevronLeft, Columns3, Database, Eye, File, FileText, Folder, FolderTree, History, Pencil, RefreshCw, Search, Table2, Trash2 } from 'lucide-react';
import {
  type PaimonCatalogResponse,
  type PaimonTableFileContentResponse,
  type PaimonTableDefinitionResponse,
  type PaimonTableFilesResponse,
  getPaimonCatalog,
  useGetPaimonTableFileContent,
  useGetPaimonTableDefinition,
  useGetPaimonTableSchema,
  useCheckPaimonCatalog,
  useCreatePaimonCatalog,
  useDeletePaimonCatalog,
  useDeletePaimonDatabase,
  useDeletePaimonTable,
  useListPaimonCatalogs,
  useListPaimonDatabases,
  useListPaimonTableFiles,
  useListPaimonTables,
  useListPaimonTableSnapshots,
  usePreviewPaimonTable,
  useUpdatePaimonCatalog,
} from '@/shared/api';
import { Badge, Button, ConfirmModal, Field, Modal, SelectField, Textarea, Tooltip } from '@/components/ui';
import { TablePagination } from '@/components/data-display/table-shell';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { ObjectTable, SimpleTable } from '@/features/resource-center/components/resource-data-table';
import { ResourceDefinitionCard } from '@/features/resource-center/components/resource-definition-card';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import { useAutoCheckUntestedConnections } from '@/features/resource-center/hooks/use-auto-check-untested-connections';
import {
  type PaimonCatalogFormState,
  connectionStatusLabel,
  emptyPaimonForm,
  formatJsonObject,
  getPaimonEndpoint,
  normalizePaimonForm,
  toPaimonForm,
  validateJsonObject,
} from '@/features/resource-center/lib/resource-center-forms';
import { formatBytes, formatDateTime } from '@/features/resource-center/lib/resource-format';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

export function PaimonConnectionsPanel() {
  const paimon = useListPaimonCatalogs(undefined, { query: { refetchOnMount: 'always' } });
  const createCatalog = useCreatePaimonCatalog();
  const updateCatalog = useUpdatePaimonCatalog();
  const deleteCatalog = useDeletePaimonCatalog();
  const checkCatalog = useCheckPaimonCatalog();
  const rows = useMemo(() => paimon.data?.list ?? [], [paimon.data?.list]);
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingCatalog, setEditingCatalog] = useState<PaimonCatalogResponse | null>(null);
  const [browsingCatalog, setBrowsingCatalog] = useState<PaimonCatalogResponse | null>(null);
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
  const total = filteredRows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(page, pageCount);
  const paginatedRows = useMemo(
    () => filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [currentPage, filteredRows, pageSize],
  );
  const selectedCatalog = paginatedRows.find((row) => row.id === selectedId) ?? paginatedRows[0];
  const saving = createCatalog.isPending || updateCatalog.isPending || deleteCatalog.isPending || checkCatalog.isPending;
  const initialLoading = !paimon.data && (paimon.isLoading || paimon.isFetching);
  const autoCheckCatalog = useCallback(async (catalog: PaimonCatalogResponse) => {
    if (!catalog.id) return;
    await checkCatalog.mutateAsync({ id: catalog.id });
  }, [checkCatalog]);
  useAutoCheckUntestedConnections({
    enabled: !initialLoading,
    items: rows,
    onCheck: autoCheckCatalog,
    onRefetch: paimon.refetch,
  });

  function resetForm() {
    setForm(emptyPaimonForm);
  }

  function openCreate() {
    resetForm();
    setCreateOpen(true);
  }

  async function openEdit(catalog: PaimonCatalogResponse) {
    if (catalog.systemBuiltIn) return;
    if (!catalog.id) return;
    try {
      const detail = await getPaimonCatalog(catalog.id);
      setForm(toPaimonForm(detail));
      setEditingCatalog(catalog);
    } catch (error) {
      toast.error(getErrorMessage(error, '读取 Paimon Catalog 详情失败'));
    }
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

  async function handleCheck(catalog: PaimonCatalogResponse) {
    if (!catalog.id) return;
    try {
      const ok = await checkCatalog.mutateAsync({ id: catalog.id });
      await paimon.refetch();
      if (ok) {
        toast.success(`Paimon Catalog「${catalog.catalogName}」S3 连通正常`);
        return;
      }
      toast.error(`Paimon Catalog「${catalog.catalogName}」S3 连通失败`);
    } catch (error) {
      await paimon.refetch();
      toast.error(getErrorMessage(error, '检测 Paimon Catalog 失败'));
    }
  }

  return (
    initialLoading ? <ResourcePanelSkeleton /> :
    <div className="grid gap-5">
      <div className="min-w-0 border border-border-subtle bg-white">
        <div className="flex flex-col gap-3 border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-5 py-5 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Database className="h-5 w-5 text-primary" />
              <h3 className="text-lg font-bold text-foreground">Paimon 湖</h3>
            </div>
            <p className="mt-1 max-w-3xl text-sm font-medium leading-6 text-muted-foreground">
              维护 Paimon Catalog 和湖仓存储配置，并浏览 Catalog 下的库表元数据。
            </p>
          </div>
          <Button size="sm" variant="primary" className="shrink-0" onClick={openCreate}>添加 Paimon Catalog</Button>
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
              placeholder="搜索 Paimon Catalog"
              className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
          </div>
        </div>
        <div className="overflow-hidden">
          <div className="w-full">
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.6fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.45fr)_10rem] gap-3 bg-slate-50 px-4 py-2.5 text-xs font-bold text-muted-foreground">
              <span>名称</span>
              <span>Metastore</span>
              <span>S3 Endpoint</span>
              <span>Warehouse</span>
              <span className="text-right">状态</span>
              <span className="text-right">操作</span>
            </div>
            {paginatedRows.length > 0 ? (
              paginatedRows.map((row) => {
                const selected = selectedCatalog?.id === row.id;
                return (
                  <div
                    key={row.id}
                    onClick={() => {
                      setSelectedId(row.id ?? null);
                      setBrowsingCatalog(row);
                    }}
                    className={cn(
                      'grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_minmax(0,0.6fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.45fr)_10rem] items-start gap-3 border-t border-border-subtle px-4 py-3 text-left text-sm transition-colors',
                      selected ? 'bg-primary/5' : 'hover:bg-slate-50',
                    )}
                  >
                    <div className="min-w-0 flex flex-col justify-center">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="break-words font-bold text-slate-900">{row.catalogName}</span>
                        {row.systemBuiltIn ? <Badge tone="info" className="shrink-0 text-[10px]">系统</Badge> : null}
                      </div>
                      {row.description ? (
                        <span className="break-words text-xs text-slate-400 font-medium mt-0.5" title={row.description}>
                          {row.description}
                        </span>
                      ) : null}
                    </div>
                    <span className="min-w-0 break-words text-slate-600">{row.metastoreType}</span>
                    <span className="min-w-0 break-all text-slate-600">{getPaimonEndpoint(row.options) ?? '-'}</span>
                    <span className="min-w-0 break-all text-slate-600">{row.warehouse}</span>
                    <span className="text-right"><ConnectionStatusBadge status={connectionStatusLabel(row.status)} /></span>
                    <span className="flex justify-end gap-2">
                      <ResourceActionButton
                        label="浏览"
                        onClick={(event) => {
                          event.stopPropagation();
                          setBrowsingCatalog(row);
                        }}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                      <ResourceActionButton
                        disabled={saving}
                        label="测试 S3"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleCheck(row);
                        }}
                      >
                        <Activity className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                      <ResourceActionButton
                        disabled={row.systemBuiltIn}
                        label={row.systemBuiltIn ? '系统内置 Catalog 不可编辑' : '编辑'}
                        onClick={(event) => {
                          event.stopPropagation();
                          void openEdit(row);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                      <ResourceActionButton
                        tone="danger"
                        disabled={row.systemBuiltIn}
                        label={row.systemBuiltIn ? '系统内置 Catalog 不可删除' : '删除'}
                        onClick={(event) => {
                          event.stopPropagation();
                          setPendingDeleteCatalog(row);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </ResourceActionButton>
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="border-t border-border-subtle px-4 py-10 text-center text-sm font-medium text-muted-foreground">
                {rows.length === 0 ? '暂无 Paimon Catalog，请添加真实连接。' : '没有匹配的 Catalog'}
              </div>
            )}
          </div>
        </div>
        <TablePagination
          disabled={paimon.isLoading || paimon.isFetching || saving}
          end={Math.min(currentPage * pageSize, total)}
          onPageChange={(nextPage) => {
            setSelectedId(null);
            setPage(nextPage);
          }}
          onPageSizeChange={(size) => {
            setSelectedId(null);
            setPage(1);
            setPageSize(size);
          }}
          page={currentPage}
          pageCount={pageCount}
          pageSize={pageSize}
          start={total === 0 ? 0 : (currentPage - 1) * pageSize + 1}
          total={total}
        />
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
      <Modal
        bodyClassName="flex min-h-0 p-0"
        cancelLabel="关闭"
        size="fullscreen"
        onOpenChange={(open) => {
          if (!open) setBrowsingCatalog(null);
        }}
        open={Boolean(browsingCatalog)}
        showSubmit={false}
        title={`浏览 Paimon Catalog · ${browsingCatalog?.catalogName ?? ''}`}
      >
        <PaimonBrowserSection catalog={browsingCatalog ?? undefined} />
      </Modal>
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

function PaimonBrowserSection({ catalog }: { catalog?: PaimonCatalogResponse }) {
  const catalogId = catalog?.id ?? 0;
  const deleteDatabase = useDeletePaimonDatabase();
  const deleteTable = useDeletePaimonTable();
  const [selectedDatabase, setSelectedDatabase] = useState('');
  const [selectedTable, setSelectedTable] = useState('');
  const [pendingDelete, setPendingDelete] = useState<
    { type: 'database'; databaseName: string } | { type: 'table'; databaseName: string; tableName: string } | null
  >(null);
  const [activeDetail, setActiveDetail] = useState<'definition' | 'schema' | 'snapshots' | 'files' | 'preview'>('definition');
  const [filesPath, setFilesPath] = useState('');
  const [selectedFilePath, setSelectedFilePath] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const refreshParams = refreshVersion > 0 ? { refresh: true } : undefined;

  const databases = useListPaimonDatabases(catalogId, refreshParams, {
    query: {
      enabled: Boolean(catalogId),
      retry: false,
    },
  });
  const databaseRows = databases.data ?? [];
  const selectedDatabaseExists = databaseRows.some((database) => database.databaseName === selectedDatabase);
  const resolvedDatabase = selectedDatabaseExists ? selectedDatabase : '';

  const tables = useListPaimonTables(catalogId, resolvedDatabase, refreshParams, {
    query: {
      enabled: Boolean(catalogId && resolvedDatabase),
      retry: false,
    },
  });
  const tableRows = tables.data ?? [];
  const selectedTableExists = tableRows.some((table) => table.tableName === selectedTable);
  const resolvedTable = selectedTableExists ? selectedTable : '';

  const schema = useGetPaimonTableSchema(catalogId, resolvedDatabase, resolvedTable, refreshParams, {
    query: {
      enabled: Boolean(catalogId && resolvedDatabase && resolvedTable),
      retry: false,
    },
  });
  const definition = useGetPaimonTableDefinition(catalogId, resolvedDatabase, resolvedTable, refreshParams, {
    query: {
      enabled: Boolean(catalogId && resolvedDatabase && resolvedTable),
      retry: false,
    },
  });
  const snapshots = useListPaimonTableSnapshots(catalogId, resolvedDatabase, resolvedTable, {
    query: {
      enabled: Boolean(catalogId && resolvedDatabase && resolvedTable && activeDetail === 'snapshots'),
      retry: false,
    },
  });
  const files = useListPaimonTableFiles(catalogId, resolvedDatabase, resolvedTable, { path: filesPath, ...refreshParams }, {
    query: {
      enabled: Boolean(catalogId && resolvedDatabase && resolvedTable && activeDetail === 'files'),
      retry: false,
    },
  });
  const fileContent = useGetPaimonTableFileContent(catalogId, resolvedDatabase, resolvedTable, { path: selectedFilePath }, {
    query: {
      enabled: Boolean(catalogId && resolvedDatabase && resolvedTable && activeDetail === 'files' && selectedFilePath),
      retry: false,
    },
  });
  const preview = usePreviewPaimonTable(catalogId, resolvedDatabase, resolvedTable, { limit: 100 }, {
    query: {
      enabled: false,
      retry: false,
    },
  });
  const refetchBrowser = useEffectEvent(() => {
    void databases.refetch();
    if (resolvedDatabase) void tables.refetch();
    if (resolvedDatabase && resolvedTable && activeDetail === 'definition') void definition.refetch();
    if (resolvedDatabase && resolvedTable && activeDetail === 'schema') void schema.refetch();
    if (resolvedDatabase && resolvedTable && activeDetail === 'snapshots') void snapshots.refetch();
    if (resolvedDatabase && resolvedTable && activeDetail === 'files') void files.refetch();
    if (resolvedDatabase && resolvedTable && activeDetail === 'preview') void preview.refetch();
  });

  useEffect(() => {
    if (refreshVersion === 0) return;
    refetchBrowser();
  }, [refreshVersion]);

  useEffect(() => {
    if (!catalogId || refreshVersion > 0 || databases.isLoading || databases.isFetching || databases.error || databaseRows.length > 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      setRefreshVersion((version) => version + 1);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [catalogId, databaseRows.length, databases.error, databases.isFetching, databases.isLoading, refreshVersion]);

  if (!catalog) {
    return (
      <div className="border border-border-subtle bg-white p-8 text-center text-sm font-medium text-muted-foreground xl:col-span-2">
        请选择一个 Paimon Catalog 后浏览库表资源。
      </div>
    );
  }

  const loadingTree = databases.isFetching || tables.isFetching;
  const detailLoading = (activeDetail === 'definition' && definition.isFetching)
    || (activeDetail === 'schema' && schema.isFetching)
    || (activeDetail === 'snapshots' && snapshots.isFetching)
    || (activeDetail === 'files' && files.isFetching)
    || (activeDetail === 'preview' && preview.isFetching);
  const detailError = databases.error
    || (resolvedDatabase ? tables.error : null)
    || (resolvedDatabase && resolvedTable && activeDetail === 'definition' ? definition.error : null)
    || (resolvedDatabase && resolvedTable && activeDetail === 'schema' ? schema.error : null)
    || (resolvedDatabase && resolvedTable && activeDetail === 'snapshots' ? snapshots.error : null)
    || (resolvedDatabase && resolvedTable && activeDetail === 'files' ? files.error : null)
    || (resolvedDatabase && resolvedTable && activeDetail === 'files' ? fileContent.error : null)
    || (resolvedDatabase && resolvedTable && activeDetail === 'preview' ? preview.error : null);
  const currentPreview = preview.data?.databaseName === resolvedDatabase && preview.data?.tableName === resolvedTable ? preview.data : undefined;
  const previewColumns = currentPreview?.columns ?? [];
  const previewRows = currentPreview?.data ?? [];
  const previewQueried = Boolean(currentPreview);
  const snapshotColumns = snapshots.data?.columns ?? [];
  const snapshotRows = snapshots.data?.rows ?? [];

  function refreshBrowser() {
    setRefreshVersion((version) => version + 1);
  }

  async function handleDelete() {
    if (!pendingDelete) return;
    try {
      if (pendingDelete.type === 'table') {
        await deleteTable.mutateAsync({
          id: catalogId,
          databaseName: pendingDelete.databaseName,
          tableName: pendingDelete.tableName,
        });
        if (resolvedDatabase === pendingDelete.databaseName && resolvedTable === pendingDelete.tableName) {
          setSelectedTable('');
          setFilesPath('');
          setSelectedFilePath('');
        }
        await tables.refetch();
        toast.success(`Paimon Table「${pendingDelete.tableName}」已删除`);
      } else {
        await deleteDatabase.mutateAsync({ id: catalogId, databaseName: pendingDelete.databaseName });
        if (resolvedDatabase === pendingDelete.databaseName) {
          setSelectedDatabase('');
          setSelectedTable('');
          setFilesPath('');
          setSelectedFilePath('');
        }
        await databases.refetch();
        toast.success(`Paimon Database「${pendingDelete.databaseName}」已删除`);
      }
      setPendingDelete(null);
    } catch (error) {
      toast.error(getErrorMessage(error, pendingDelete.type === 'table' ? '删除 Paimon Table 失败' : '删除 Paimon Database 失败'));
    }
  }

  return (
    <>
      <div className="grid min-h-0 w-full flex-1 grid-rows-[auto_minmax(0,1fr)] bg-slate-50/60">
      <div className="flex items-center justify-between gap-4 border-b border-border-subtle bg-white px-5 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <Database className="h-4 w-4 text-primary" />
            {catalog.catalogName}
          </div>
          <div className="mt-1 truncate text-xs font-semibold text-slate-400">{catalog.warehouse || '未配置 Warehouse'}</div>
        </div>
        <Tooltip
          content="绕过 3 小时缓存，重新读取 Database、Table 和当前详情"
          side="left"
          tooltipClassName="whitespace-normal w-60 text-left leading-4"
        >
          <Button size="sm" variant="ghost" className="h-8 px-3" onClick={refreshBrowser} disabled={loadingTree || detailLoading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loadingTree || detailLoading ? 'animate-spin' : ''}`} />
            刷新
          </Button>
        </Tooltip>
      </div>

      <div className="grid min-h-0 gap-0 xl:grid-cols-[22rem_minmax(0,1fr)]">
        <div className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] border-r border-border-subtle bg-white">
          <div className="flex h-11 items-center justify-between border-b border-border-subtle px-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <FolderTree className="h-4 w-4 text-primary" />
              库表目录
            </div>
            <span className="text-xs font-bold text-slate-400">{databaseRows.length} DB</span>
          </div>
          <div className="min-h-0 overflow-auto p-3">
            {databases.isLoading ? (
              <div className="px-2 py-8 text-center text-xs font-semibold text-slate-400">正在加载 Database...</div>
            ) : databaseRows.length ? (
              <div className="space-y-2">
                {databaseRows.map((database) => {
                  const databaseName = database.databaseName ?? '';
                  const activeDatabase = resolvedDatabase === databaseName;
                  return (
                    <div key={databaseName} className={cn('rounded-lg border bg-white transition', activeDatabase ? 'border-primary/30 shadow-sm' : 'border-slate-200')}>
                      <div className={cn('flex items-center', activeDatabase && 'bg-primary/5')}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDatabase((current) => (current === databaseName ? '' : databaseName));
                            setSelectedTable('');
                            setFilesPath('');
                            setSelectedFilePath('');
                          }}
                          className={`flex h-9 min-w-0 flex-1 items-center justify-between pl-3 pr-2 text-left text-xs font-bold transition ${
                            activeDatabase ? 'text-primary' : 'text-slate-700 hover:bg-slate-50 hover:text-primary'
                          }`}
                        >
                          <span className="truncate">{databaseName}</span>
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-400">{activeDatabase ? '收起' : '展开'}</span>
                        </button>
                        <Tooltip content="删除空 Database" side="right">
                          <button
                            type="button"
                            aria-label={`删除 Database ${databaseName}`}
                            className="mr-1.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                            onClick={() => setPendingDelete({ type: 'database', databaseName })}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      </div>
                      {activeDatabase ? (
                        <div className="border-t border-slate-100 p-1.5">
                          {tables.isFetching ? (
                            <div className="px-2 py-3 text-xs font-semibold text-slate-400">加载表...</div>
                          ) : tableRows.length ? (
                            tableRows.map((table) => {
                              const tableName = table.tableName ?? '';
                              const activeTable = resolvedTable === tableName;
                              return (
                                <div key={`${databaseName}.${tableName}`} className={cn('flex items-center rounded-md', activeTable && 'bg-primary/10')}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedTable(tableName);
                                      setFilesPath('');
                                      setSelectedFilePath('');
                                    }}
                                    className={`flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-xs font-semibold transition ${
                                      activeTable ? 'text-primary' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                    }`}
                                  >
                                    <Table2 className="h-3.5 w-3.5 shrink-0" />
                                    <span className="min-w-0 truncate">{tableName}</span>
                                  </button>
                                  <Tooltip content="删除 Table" side="right">
                                    <button
                                      type="button"
                                      aria-label={`删除 Table ${tableName}`}
                                      className="mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                                      onClick={() => setPendingDelete({ type: 'table', databaseName, tableName })}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </Tooltip>
                                </div>
                              );
                            })
                          ) : (
                            <div className="px-2 py-3 text-xs font-semibold text-slate-400">暂无表</div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="px-2 py-8 text-center text-xs font-semibold text-slate-400">暂无 Database</div>
            )}
          </div>
        </div>

        <div className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] bg-white">
          <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-3 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">当前 Paimon 对象</div>
              <div className="mt-1 truncate text-sm font-bold text-slate-900">
                {resolvedDatabase && resolvedTable ? `${catalog.catalogName}.${resolvedDatabase}.${resolvedTable}` : '请选择 Paimon 对象'}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 p-1">
              {[
                { key: 'definition', label: '定义', icon: FileText },
                { key: 'schema', label: 'Schema', icon: Columns3 },
                { key: 'snapshots', label: '快照', icon: History },
                { key: 'files', label: '文件', icon: Folder },
                { key: 'preview', label: '预览', icon: Eye },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActiveDetail(item.key as 'definition' | 'schema' | 'snapshots' | 'files' | 'preview')}
                    className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-bold transition ${
                      activeDetail === item.key ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="min-h-0 overflow-auto p-5">
            {detailError ? (
              <div className="rounded-lg border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
                {activeDetail === 'preview' ? 'Paimon 预览失败' : 'Paimon 浏览失败'}：{getErrorMessage(detailError, '请检查 Paimon Catalog 配置、后端 Paimon 依赖；预览功能还需检查内置运行时 SQL Gateway')}
              </div>
            ) : !resolvedDatabase || !resolvedTable ? (
              <div className="flex h-full min-h-[360px] items-center justify-center text-sm font-medium text-muted-foreground">请选择左侧库表。</div>
            ) : detailLoading ? (
              <div className="flex h-full min-h-[360px] items-center justify-center text-sm font-medium text-muted-foreground">正在加载 Paimon 元数据...</div>
            ) : activeDetail === 'definition' ? (
              <TableDefinitionPanel definition={definition.data} />
            ) : activeDetail === 'schema' ? (
              <SimpleTable
                columns={['字段', '类型', '可空', '键', '扩展']}
                rows={(schema.data?.columns ?? []).map((column) => [
                  column.name ?? '-',
                  column.type ?? '-',
                  column.nullable ?? '-',
                  column.key ?? '-',
                  column.extras || column.watermark || '-',
                ])}
                empty="暂无 Schema 信息"
              />
            ) : activeDetail === 'snapshots' ? (
              snapshotRows.length ? (
                <ObjectTable columns={snapshotColumns} rows={snapshotRows} />
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
                  {snapshots.data?.message || '暂无快照信息'}
                </div>
              )
            ) : activeDetail === 'files' ? (
              <TableFilesPanel
                files={files.data}
                fileContent={fileContent.data}
                fileContentLoading={fileContent.isFetching}
                loading={files.isFetching}
                onChangePath={(nextPath) => {
                  setFilesPath(nextPath);
                  setSelectedFilePath('');
                }}
                onOpenFile={(path) => setSelectedFilePath(path)}
              />
            ) : activeDetail === 'preview' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-xs font-semibold text-slate-500">数据预览会向 Flink SQL Gateway 发送 SELECT 查询，默认限制 100 行。</div>
                  <Button size="sm" variant="primary" disabled={preview.isFetching} onClick={() => void preview.refetch()}>
                    {preview.isFetching ? '查询中...' : '查询预览'}
                  </Button>
                </div>
                {previewRows.length ? (
                  <ObjectTable columns={previewColumns.map((column) => column.name ?? '-')} rows={previewRows as Array<Record<string, unknown>>} />
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
                    {previewQueried ? '查询完成，暂无数据' : '点击「查询预览」读取前 100 行数据'}
                  </div>
                )}
              </div>
            ) : null}
          </div>
      </div>
        </div>
      </div>
      <ConfirmModal
        confirmLabel="删除"
        description={pendingDelete?.type === 'table'
          ? `删除后将永久移除 Table「${pendingDelete.databaseName}.${pendingDelete.tableName}」及其数据，此操作不可恢复。`
          : `仅空 Database 可以删除。确认删除 Database「${pendingDelete?.databaseName ?? ''}」吗？`}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => void handleDelete()}
        open={Boolean(pendingDelete)}
        title={pendingDelete?.type === 'table' ? '删除 Paimon Table' : '删除 Paimon Database'}
        tone="danger"
      />
    </>
  );
}

function TableDefinitionPanel({ definition }: { definition?: PaimonTableDefinitionResponse }) {
  if (!definition) {
    return <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">暂无表定义信息</div>;
  }
  const tableDefinition = definition;
  const options = Object.entries(definition.options ?? {}).map(([key, value]) => ({ key, value }));

  async function copySql() {
    try {
      await navigator.clipboard.writeText(tableDefinition.createTableSql ?? '');
      toast.success('表定义 SQL 已复制');
    } catch {
      toast.error('复制失败，请手动复制');
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <ResourceDefinitionCard label="表名" value={definition.qualifiedName || `${definition.databaseName}.${definition.tableName}`} />
        <ResourceDefinitionCard label="Schema" value={`ID ${definition.schemaId ?? '-'} / V${definition.schemaVersion ?? '-'}`} />
        <ResourceDefinitionCard label="主键" value={(definition.primaryKeys ?? []).join(', ') || '-'} />
        <ResourceDefinitionCard label="分区" value={(definition.partitionKeys ?? []).join(', ') || '-'} />
        <ResourceDefinitionCard label="Bucket" value={definition.numBuckets == null ? '-' : String(definition.numBuckets)} />
        <ResourceDefinitionCard label="Bucket Key" value={(definition.bucketKeys ?? []).join(', ') || '-'} />
        <ResourceDefinitionCard label="注释" value={definition.comment || '-'} className="md:col-span-2" />
      </div>

      <div className="rounded-lg border border-border-subtle bg-slate-950 shadow-sm">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-400">CREATE TABLE</div>
          <Button size="sm" variant="ghost" className="h-7 text-slate-200 hover:bg-white/10 hover:text-white" onClick={copySql}>
            复制 SQL
          </Button>
        </div>
        <pre className="max-h-[360px] overflow-auto p-4 text-xs leading-5 text-slate-100">
          <code>{definition.createTableSql || '-- 暂无 DDL'}</code>
        </pre>
      </div>

      <div>
        <div className="mb-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">Options</div>
        {options.length ? (
          <ObjectTable columns={['key', 'value']} rows={options} />
        ) : (
          <div className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm font-medium text-slate-400">暂无 Options</div>
        )}
      </div>
    </div>
  );
}

function TableFilesPanel({
  fileContent,
  fileContentLoading,
  files,
  loading,
  onChangePath,
  onOpenFile,
}: {
  fileContent?: PaimonTableFileContentResponse;
  fileContentLoading: boolean;
  files?: PaimonTableFilesResponse;
  loading: boolean;
  onChangePath: (path: string) => void;
  onOpenFile: (path: string) => void;
}) {
  const entries = files?.entries ?? [];
  const currentPath = files?.currentPath ?? '';

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
        <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Table Path</div>
        <div className="mt-1 truncate font-mono text-xs font-semibold text-slate-700" title={files?.tablePath}>{files?.tablePath || '-'}</div>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-white p-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">当前目录</div>
          <div className="mt-1 truncate font-mono text-xs font-bold text-slate-800">{currentPath || '/'}</div>
        </div>
        <Button size="sm" variant="ghost" className="h-8 shrink-0" disabled={!currentPath || loading} onClick={() => onChangePath(files?.parentPath ?? '')}>
          <ChevronLeft className="h-3.5 w-3.5" />
          返回上级
        </Button>
      </div>

      {entries.length ? (
        <div className="overflow-auto rounded-lg border border-border-subtle">
          <table className="min-w-full text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-3 py-2 font-bold">名称</th>
                <th className="px-3 py-2 font-bold">类型</th>
                <th className="px-3 py-2 font-bold">大小</th>
                <th className="px-3 py-2 font-bold">修改时间</th>
                <th className="px-3 py-2 font-bold">路径</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle bg-white">
              {entries.map((entry) => {
                const isDirectory = entry.type === 'directory';
                return (
                  <tr
                    key={entry.path}
                    className="cursor-pointer hover:bg-slate-50"
                    onClick={() => (isDirectory ? onChangePath(entry.path ?? '') : onOpenFile(entry.path ?? ''))}
                  >
                    <td className="max-w-[280px] px-3 py-2 font-bold text-slate-800">
                      <span className="inline-flex min-w-0 items-center gap-2">
                        {isDirectory ? <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" /> : <File className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                        <span className="truncate">{entry.name ?? '-'}</span>
                      </span>
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-600">{isDirectory ? '目录' : '文件'}</td>
                    <td className="px-3 py-2 font-medium text-slate-600">{isDirectory ? '-' : formatBytes(entry.size)}</td>
                    <td className="px-3 py-2 font-medium text-slate-600">{formatDateTime(entry.lastModified)}</td>
                    <td className="max-w-[360px] truncate px-3 py-2 font-mono text-[11px] font-medium text-slate-500" title={entry.path ?? ''}>{entry.path ?? '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
          {loading ? '正在读取目录...' : '当前目录暂无文件'}
        </div>
      )}

      <FileContentPreview content={fileContent} loading={fileContentLoading} />
    </div>
  );
}

function FileContentPreview({ content, loading }: { content?: PaimonTableFileContentResponse; loading: boolean }) {
  if (loading) {
    return <div className="rounded-lg border border-border-subtle bg-slate-50 px-4 py-6 text-sm font-medium text-slate-500">正在读取文件内容...</div>;
  }
  if (!content) {
    return <div className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm font-medium text-slate-400">点击文件后在这里查看内容。</div>;
  }
  const structuredRows = content.rows ?? [];
  const structuredColumns = content.columns ?? [];
  return (
    <div className="rounded-lg border border-border-subtle bg-white">
      <div className="flex flex-col gap-2 border-b border-border-subtle px-4 py-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-slate-900">{content.name || content.path}</div>
          <div className="mt-1 flex flex-wrap gap-2 text-[11px] font-semibold text-slate-400">
            <span>{formatBytes(content.size)}</span>
            <span>{content.contentType || 'unknown'}</span>
            {content.truncated ? <span>已截断显示前 256KB</span> : null}
          </div>
        </div>
      </div>
      {structuredRows.length ? (
        <div className="p-4">
          <ObjectTable columns={structuredColumns} rows={structuredRows} />
        </div>
      ) : content.viewable ? (
        <pre className="max-h-[420px] overflow-auto bg-slate-950 p-4 text-xs leading-5 text-slate-100">
          <code>{content.content || ''}</code>
        </pre>
      ) : (
        <div className="px-4 py-10 text-center text-sm font-medium text-slate-400">
          {content.message || '当前文件不是可直接预览的文本文件'}
        </div>
      )}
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
  const advancedOptionsError = validateJsonObject(form.advancedOptions);
  const canSubmit = Boolean(
    form.catalogName.trim()
    && form.metastoreType?.trim()
    && form.warehouse.trim()
    && !advancedOptionsError,
  );
  const formatAdvancedOptions = () => {
    if (advancedOptionsError) return;
    onFormChange({ ...form, advancedOptions: formatJsonObject(form.advancedOptions) });
  };

  return (
    <Modal disabled={disabled} submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="Catalog 名称"
          value={form.catalogName}
          onChange={(event) => onFormChange({ ...form, catalogName: event.target.value })}
          placeholder="paimon"
          required
          error={open && !form.catalogName.trim() ? '请输入 Catalog 名称' : undefined}
        />
        <SelectField
          label="Metastore"
          value={form.metastoreType}
          onValueChange={(value) => onFormChange({ ...form, metastoreType: value })}
          required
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
            placeholder="s3://rayflow-artifacts/lakehouse/default"
            required
            error={open && !form.warehouse.trim() ? '请输入 Warehouse' : undefined}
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
          type="text"
          value={form.s3SecretKey}
          onChange={(event) => onFormChange({ ...form, s3SecretKey: event.target.value })}
          placeholder="secret key"
        />
        <SelectField
          label="Path Style Access"
          value={form.s3PathStyleAccess}
          onValueChange={(value) => onFormChange({ ...form, s3PathStyleAccess: value })}
          required
          options={[
            { label: 'true', value: 'true' },
            { label: 'false', value: 'false' },
          ]}
        />
        <SelectField
          label="状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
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
          <div className="relative">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="absolute right-0 top-0 z-10 h-6 px-2 text-[11px]"
              disabled={!form.advancedOptions.trim() || Boolean(advancedOptionsError)}
              onClick={formatAdvancedOptions}
            >
              格式化 JSON
            </Button>
            <Textarea
              className="min-h-40 resize-y font-mono text-[13px]"
              label="高级 Options(JSON)"
              value={form.advancedOptions}
              onBlur={formatAdvancedOptions}
              onChange={(event) => onFormChange({ ...form, advancedOptions: event.target.value })}
              placeholder={'{\n  "fs.s3a.connection.timeout": "600"\n}'}
              spellCheck={false}
              error={advancedOptionsError}
              hint="输入 JSON 对象，失焦后自动格式化。"
            />
          </div>
        </div>
      </div>
    </Modal>
  );
}
