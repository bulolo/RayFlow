'use client';

import { Button, ConfirmModal, Textarea, Tooltip } from '@/components/ui';
import { ObjectTable, SimpleTable } from '@/features/resource-center/components/resource-data-table';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import {
  ApiError,
  type PaimonCatalogResponse,
  type PaimonTablePreviewResponse,
  useDeletePaimonDatabase,
  useDeletePaimonTable,
  useGetPaimonSnapshotLineage,
  useGetPaimonTableDefinition,
  useGetPaimonTableFileContent,
  useGetPaimonTableSchema,
  useListPaimonDatabases,
  useListPaimonTableFiles,
  useListPaimonTableSnapshots,
  useListPaimonTables,
  queryPaimonTableSql,
} from '@/shared/api';
import {
  Columns3,
  Database,
  Eye,
  FileText,
  Folder,
  FolderTree,
  History,
  Info,
  Loader2,
  RefreshCw,
  Table2,
  Trash2,
} from 'lucide-react';
import { type MouseEvent as ReactMouseEvent, useEffect, useEffectEvent, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import {
  DrilldownPanel,
  FileContentPreview,
  SnapshotLineagePanel,
  SnapshotTable,
  TableDefinitionPanel,
  TableFilesPanel,
} from './paimon-table-details';

function quoteFlinkIdentifier(value: string) {
  return `\`${value.replace(/`/g, '``')}\``;
}

type PendingPaimonDelete =
  | { type: 'database'; databaseName: string }
  | { type: 'table'; databaseName: string; tableName: string };

type ActivePaimonDelete = PendingPaimonDelete & { status: 'deleting' | 'uncertain' };

export function PaimonBrowserSection({ catalog }: { catalog?: PaimonCatalogResponse }) {
  const catalogId = catalog?.id ?? 0;
  const deleteDatabase = useDeletePaimonDatabase();
  const deleteTable = useDeletePaimonTable();
  const [selectedDatabase, setSelectedDatabase] = useState('');
  const [selectedTable, setSelectedTable] = useState('');
  const [pendingDelete, setPendingDelete] = useState<PendingPaimonDelete | null>(null);
  const [activeDelete, setActiveDelete] = useState<ActivePaimonDelete | null>(null);
  const [activeDetail, setActiveDetail] = useState<
    'definition' | 'schema' | 'snapshots' | 'files' | 'preview'
  >('definition');
  const [filesPath, setFilesPath] = useState('');
  const [filesPage, setFilesPage] = useState(1);
  const [selectedFilePath, setSelectedFilePath] = useState('');
  const [filePathHistory, setFilePathHistory] = useState<string[]>([]);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<number | null>(null);
  const [treeWidth, setTreeWidth] = useState(352);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [sqlDraft, setSqlDraft] = useState('');
  const [lastSqlQueryContext, setLastSqlQueryContext] = useState('');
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
  const sqlQueryContext = `${catalogId}:${resolvedDatabase}:${resolvedTable}`;
  const sqlQuery = useMutation<PaimonTablePreviewResponse, Error, string>({
    mutationFn: (sql) => queryPaimonTableSql(catalogId, resolvedDatabase, resolvedTable, { sql, limit: 100 }),
    onMutate: () => setLastSqlQueryContext(''),
    onSuccess: () => setLastSqlQueryContext(sqlQueryContext),
  });

  const schema = useGetPaimonTableSchema(catalogId, resolvedDatabase, resolvedTable, refreshParams, {
    query: {
      enabled: Boolean(catalogId && resolvedDatabase && resolvedTable && activeDetail === 'schema'),
      retry: false,
    },
  });
  const definition = useGetPaimonTableDefinition(catalogId, resolvedDatabase, resolvedTable, refreshParams, {
    query: {
      enabled: Boolean(catalogId && resolvedDatabase && resolvedTable && activeDetail === 'definition'),
      retry: false,
    },
  });
  const snapshots = useListPaimonTableSnapshots(catalogId, resolvedDatabase, resolvedTable, {
    query: {
      enabled: Boolean(catalogId && resolvedDatabase && resolvedTable && activeDetail === 'snapshots'),
      retry: false,
    },
  });
  const snapshotLineage = useGetPaimonSnapshotLineage(
    catalogId,
    resolvedDatabase,
    resolvedTable,
    selectedSnapshotId ?? 0,
    {
      query: {
        enabled: Boolean(catalogId && resolvedDatabase && resolvedTable && selectedSnapshotId),
        retry: false,
      },
    },
  );
  const files = useListPaimonTableFiles(
    catalogId,
    resolvedDatabase,
    resolvedTable,
    { path: filesPath, page: filesPage, size: 200, ...refreshParams },
    {
      query: {
        enabled: Boolean(catalogId && resolvedDatabase && resolvedTable && activeDetail === 'files'),
        retry: false,
      },
    },
  );
  const fileContent = useGetPaimonTableFileContent(
    catalogId,
    resolvedDatabase,
    resolvedTable,
    { path: selectedFilePath },
    {
      query: {
        enabled: Boolean(catalogId && resolvedDatabase && resolvedTable && selectedFilePath),
        retry: false,
      },
    },
  );
  useEffect(() => {
    if (!resolvedDatabase || !resolvedTable) {
      setSqlDraft('');
      setLastSqlQueryContext('');
      return;
    }
    const tableRef = `${quoteFlinkIdentifier(catalog?.catalogName ?? '')}.${quoteFlinkIdentifier(resolvedDatabase)}.${quoteFlinkIdentifier(resolvedTable)}`;
    setSqlDraft(`SELECT * FROM ${tableRef} LIMIT 100;`);
    setLastSqlQueryContext('');
  }, [catalog?.catalogName, resolvedDatabase, resolvedTable]);
  const refetchBrowser = useEffectEvent(() => {
    void databases.refetch();
    if (resolvedDatabase) void tables.refetch();
    if (resolvedDatabase && resolvedTable && activeDetail === 'definition') void definition.refetch();
    if (resolvedDatabase && resolvedTable && activeDetail === 'schema') void schema.refetch();
    if (resolvedDatabase && resolvedTable && activeDetail === 'snapshots') void snapshots.refetch();
    if (resolvedDatabase && resolvedTable && activeDetail === 'files') void files.refetch();
  });

  useEffect(() => {
    if (refreshVersion === 0) return;
    refetchBrowser();
  }, [refreshVersion]);

  useEffect(() => {
    if (
      !catalogId ||
      refreshVersion > 0 ||
      databases.isLoading ||
      databases.isFetching ||
      databases.error ||
      databaseRows.length > 0
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      setRefreshVersion((version) => version + 1);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    catalogId,
    databaseRows.length,
    databases.error,
    databases.isFetching,
    databases.isLoading,
    refreshVersion,
  ]);

  if (!catalog) {
    return (
      <div className="border border-border-subtle bg-white p-8 text-center text-sm font-medium text-muted-foreground xl:col-span-2">
        请选择一个 Paimon Catalog 后浏览库表资源。
      </div>
    );
  }

  const loadingTree = databases.isFetching || tables.isFetching;
  const detailLoading =
    (activeDetail === 'definition' && definition.isFetching) ||
    (activeDetail === 'schema' && schema.isFetching) ||
    (activeDetail === 'snapshots' && snapshots.isFetching) ||
    (activeDetail === 'files' && files.isFetching) ||
    (activeDetail === 'preview' && sqlQuery.isPending);
  const detailError =
    databases.error ||
    (resolvedDatabase ? tables.error : null) ||
    (resolvedDatabase && resolvedTable && activeDetail === 'definition' ? definition.error : null) ||
    (resolvedDatabase && resolvedTable && activeDetail === 'schema' ? schema.error : null) ||
    (resolvedDatabase && resolvedTable && activeDetail === 'snapshots' ? snapshots.error : null) ||
    (resolvedDatabase && resolvedTable && activeDetail === 'files' ? files.error : null) ||
    (resolvedDatabase && resolvedTable && activeDetail === 'preview' ? sqlQuery.error : null);
  const currentSqlResult = lastSqlQueryContext === sqlQueryContext ? sqlQuery.data : undefined;
  const currentPreview = currentSqlResult?.databaseName === resolvedDatabase && currentSqlResult?.tableName === resolvedTable
    ? currentSqlResult
    : undefined;
  const previewColumns = currentPreview?.columns ?? [];
  const previewRows = currentPreview?.data ?? [];
  const previewQueried = Boolean(currentPreview);
  const snapshotRows = (snapshots.data?.rows ?? []) as Array<Record<string, unknown>>;

  function refreshBrowser() {
    setRefreshVersion((version) => version + 1);
  }

  function clearDrilldown() {
    setSelectedFilePath('');
    setFilePathHistory([]);
    setSelectedSnapshotId(null);
  }

  function switchDetail(detail: typeof activeDetail) {
    clearDrilldown();
    setActiveDetail(detail);
  }

  function openSnapshotLineage(snapshotId: number) {
    setSelectedFilePath('');
    setFilePathHistory([]);
    setSelectedSnapshotId(snapshotId);
  }

  function openFile(path: string) {
    setSelectedFilePath(path);
    setFilePathHistory([]);
  }

  function drillIntoFile(path: string) {
    if (selectedFilePath) setFilePathHistory((history) => [...history, selectedFilePath]);
    setSelectedFilePath(path);
  }

  function backDrilldown() {
    const previousPath = filePathHistory.at(-1);
    if (selectedFilePath && previousPath) {
      setSelectedFilePath(previousPath);
      setFilePathHistory((history) => history.slice(0, -1));
      return;
    }
    if (selectedFilePath) {
      setSelectedFilePath('');
      setFilePathHistory([]);
      return;
    }
    setSelectedSnapshotId(null);
  }

  function startTreeResize(event: ReactMouseEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = treeWidth;
    const handleMouseMove = (moveEvent: MouseEvent) => {
      setTreeWidth(Math.min(560, Math.max(280, startWidth + moveEvent.clientX - startX)));
    };
    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  }

  async function handleDelete() {
    if (!pendingDelete || deleteTable.isPending || deleteDatabase.isPending) return;
    const target = pendingDelete;
    setPendingDelete(null);
    setActiveDelete({ ...target, status: 'deleting' });
    try {
      if (target.type === 'table') {
        await deleteTable.mutateAsync({
          id: catalogId,
          databaseName: target.databaseName,
          tableName: target.tableName,
        });
        if (resolvedDatabase === target.databaseName && resolvedTable === target.tableName) {
          setSelectedTable('');
          setFilesPath('');
          setFilesPage(1);
          clearDrilldown();
        }
        await tables.refetch();
        toast.success(`Paimon Table「${target.tableName}」已删除`);
      } else {
        await deleteDatabase.mutateAsync({ id: catalogId, databaseName: target.databaseName });
        if (resolvedDatabase === target.databaseName) {
          setSelectedDatabase('');
          setSelectedTable('');
          setFilesPath('');
          setFilesPage(1);
          clearDrilldown();
        }
        await databases.refetch();
        toast.success(`Paimon Database「${target.databaseName}」已删除`);
      }
      setActiveDelete(null);
    } catch (error) {
      if (
        target.type === 'table' &&
        error instanceof ApiError &&
        [0, 502, 504].includes(error.status)
      ) {
        setActiveDelete({ ...target, status: 'uncertain' });
        toast.error('删除请求连接中断或超时，后台可能仍在删除。请稍后刷新表列表确认结果，勿重复提交删除。');
        return;
      }
      setActiveDelete(null);
      toast.error(
        getErrorMessage(
          error,
          target.type === 'table' ? '删除 Paimon Table 失败' : '删除 Paimon Database 失败',
        ),
      );
    }
  }

  return (
    <>
      <div className="grid min-h-0 w-full flex-1 grid-rows-[auto_auto_minmax(0,1fr)] bg-slate-50/60">
        <div className="flex items-center justify-between gap-4 border-b border-border-subtle bg-white px-5 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Database className="h-4 w-4 text-primary" />
              {catalog.catalogName}
            </div>
            <div className="mt-1 truncate text-xs font-semibold text-slate-400">
              {catalog.warehouse || '未配置 Warehouse'}
            </div>
          </div>
          <Tooltip
            content="绕过 3 小时缓存，重新读取 Database、Table 和当前详情"
            side="left"
            tooltipClassName="whitespace-normal w-60 text-left leading-4"
          >
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-3"
              onClick={refreshBrowser}
              disabled={loadingTree || detailLoading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingTree || detailLoading ? 'animate-spin' : ''}`} />
              刷新
            </Button>
          </Tooltip>
        </div>

        {activeDelete ? (
          <div
            className={cn(
              'flex items-center justify-between gap-3 border-b px-5 py-2.5 text-xs font-semibold',
              activeDelete.status === 'uncertain'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-sky-200 bg-sky-50 text-sky-900',
            )}
            role="status"
            aria-live="polite"
          >
            <div className="flex min-w-0 items-center gap-2">
              {activeDelete.status === 'uncertain' ? (
                <Info className="h-4 w-4 shrink-0" />
              ) : (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              )}
              <span className="truncate">
                {activeDelete.status === 'uncertain'
                  ? `删除请求超时，无法确认「${activeDelete.type === 'table' ? `${activeDelete.databaseName}.${activeDelete.tableName}` : activeDelete.databaseName}」是否仍在清理。请刷新目录确认结果，避免重复删除。`
                  : activeDelete.type === 'table'
                    ? `正在删除 Paimon Table「${activeDelete.databaseName}.${activeDelete.tableName}」，大表清理可能需要较长时间。`
                    : `正在删除 Paimon Database「${activeDelete.databaseName}」…`}
              </span>
            </div>
            {activeDelete.status === 'uncertain' ? (
              <Button size="sm" variant="ghost" className="h-7 shrink-0 px-2 text-xs" onClick={() => setActiveDelete(null)}>
                我已确认清理完成，关闭提示
              </Button>
            ) : null}
          </div>
        ) : null}

        <div className="flex min-h-0 flex-col gap-0 xl:flex-row">
          <div
            className="relative grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] border-r border-border-subtle bg-white xl:shrink-0"
            style={{ width: `min(100%, ${treeWidth}px)` }}
          >
            <Tooltip
              content="拖动调整库表目录宽度"
              side="right"
              className="absolute -right-1 top-0 z-20 hidden h-full w-2 xl:block"
            >
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label="拖动调整库表目录宽度"
                onMouseDown={startTreeResize}
                className="h-full w-full cursor-col-resize bg-zinc-100 transition hover:bg-primary/20"
              />
            </Tooltip>
            <div className="flex h-11 items-center justify-between border-b border-border-subtle px-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <FolderTree className="h-4 w-4 text-primary" />
                库表目录
              </div>
              <span className="text-xs font-bold text-slate-400">{databaseRows.length} DB</span>
            </div>
            <div className="min-h-0 overflow-auto p-3">
              {databases.isLoading ? (
                <div className="px-2 py-8 text-center text-xs font-semibold text-slate-400">
                  正在加载 Database...
                </div>
              ) : databaseRows.length ? (
                <div className="space-y-2">
                  {databaseRows.map((database) => {
                    const databaseName = database.databaseName ?? '';
                    const activeDatabase = resolvedDatabase === databaseName;
                    return (
                      <div
                        key={databaseName}
                        className={cn(
                          'rounded-lg border bg-white transition',
                          activeDatabase ? 'border-primary/30 shadow-sm' : 'border-slate-200',
                        )}
                      >
                        <div className={cn('flex items-center', activeDatabase && 'bg-primary/5')}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDatabase((current) =>
                                current === databaseName ? '' : databaseName,
                              );
                              setSelectedTable('');
                              setFilesPath('');
                              setFilesPage(1);
                              clearDrilldown();
                            }}
                            className={`flex h-9 min-w-0 flex-1 items-center justify-between pl-3 pr-2 text-left text-xs font-bold transition ${
                              activeDatabase
                                ? 'text-primary'
                                : 'text-slate-700 hover:bg-slate-50 hover:text-primary'
                            }`}
                          >
                            <span className="truncate">{databaseName}</span>
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-400">
                              {activeDatabase ? '收起' : '展开'}
                            </span>
                          </button>
                          <Tooltip content="删除空 Database" side="right">
                            <button
                              type="button"
                              aria-label={`删除 Database ${databaseName}`}
                              disabled={Boolean(activeDelete)}
                              className="mr-1.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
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
                                  <div
                                    key={`${databaseName}.${tableName}`}
                                    className={cn(
                                      'flex items-center rounded-md',
                                      activeTable && 'bg-primary/10',
                                    )}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedTable(tableName);
                                        setFilesPath('');
                                        setFilesPage(1);
                                        clearDrilldown();
                                      }}
                                      className={`flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-xs font-semibold transition ${
                                        activeTable
                                          ? 'text-primary'
                                          : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                      }`}
                                    >
                                      <Table2 className="h-3.5 w-3.5 shrink-0" />
                                      <span className="min-w-0 truncate">{tableName}</span>
                                    </button>
                                    <Tooltip content="删除 Table" side="right">
                                      <button
                                        type="button"
                                        aria-label={`删除 Table ${tableName}`}
                                        disabled={Boolean(activeDelete)}
                                        className="mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                                        onClick={() =>
                                          setPendingDelete({ type: 'table', databaseName, tableName })
                                        }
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
                <div className="px-2 py-8 text-center text-xs font-semibold text-slate-400">
                  暂无 Database
                </div>
              )}
            </div>
          </div>

          <div className="grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] bg-white">
            <div className="flex flex-col gap-3 border-b border-border-subtle px-5 py-3 md:flex-row md:items-center md:justify-between">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
                  当前 Paimon 对象
                </div>
                <div className="mt-1 truncate text-sm font-bold text-slate-900">
                  {resolvedDatabase && resolvedTable
                    ? `${catalog.catalogName}.${resolvedDatabase}.${resolvedTable}`
                    : '请选择 Paimon 对象'}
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
                      onClick={() => switchDetail(item.key as typeof activeDetail)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-bold transition ${
                        activeDetail === item.key
                          ? 'bg-white text-primary shadow-sm'
                          : 'text-slate-500 hover:text-slate-800'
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
              {activeDetail === 'preview' ? (
                <div
                  role="note"
                  className="mb-3 flex items-center gap-2 rounded-lg border border-sky-100 bg-sky-50/70 px-3 py-2 text-xs leading-5 text-sky-900"
                >
                  <Info aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <p>通过 Flink SQL Gateway 执行只读查询，结果最多显示 100 行；首次查询可能需要等待。</p>
                </div>
              ) : null}
              {!resolvedDatabase || !resolvedTable ? (
                <div className="flex h-full min-h-[360px] items-center justify-center text-sm font-medium text-muted-foreground">
                  请选择左侧库表。
                </div>
              ) : selectedFilePath ? (
                <DrilldownPanel
                  title={fileContent.data?.name || selectedFilePath.split('/').pop() || '文件预览'}
                  path={selectedFilePath}
                  onBack={backDrilldown}
                  onExit={selectedSnapshotId || filePathHistory.length ? clearDrilldown : undefined}
                  exitLabel={
                    selectedSnapshotId
                      ? '返回快照列表'
                      : activeDetail === 'files'
                        ? '返回文件目录'
                        : '返回快照列表'
                  }
                >
                  <FileContentPreview
                    content={fileContent.data}
                    error={fileContent.error}
                    loading={fileContent.isFetching}
                    onOpenFile={drillIntoFile}
                  />
                </DrilldownPanel>
              ) : selectedSnapshotId ? (
                <DrilldownPanel
                  title={`Snapshot #${selectedSnapshotId} 完整链路`}
                  path={`${resolvedDatabase}.${resolvedTable}`}
                  onBack={backDrilldown}
                >
                  <SnapshotLineagePanel
                    lineage={snapshotLineage.data}
                    error={snapshotLineage.error}
                    loading={snapshotLineage.isFetching}
                    onOpenFile={drillIntoFile}
                  />
                </DrilldownPanel>
              ) : detailError ? (
                <div className="rounded-lg border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
                  {activeDetail === 'preview' ? 'Paimon 预览失败' : 'Paimon 浏览失败'}：
                  {getErrorMessage(
                    detailError,
                    '请检查 Paimon Catalog 配置、后端 Paimon 依赖；预览功能还需检查内置运行时 SQL Gateway',
                  )}
                </div>
              ) : detailLoading ? (
                <div className="flex h-full min-h-[360px] items-center justify-center text-sm font-medium text-muted-foreground">
                  正在加载 Paimon 元数据...
                </div>
              ) : activeDetail === 'definition' ? (
                <TableDefinitionPanel definition={definition.data} />
              ) : activeDetail === 'schema' ? (
                <SimpleTable
                  columns={['字段', '类型', '可空', '键', '默认值', '注释']}
                  rows={(schema.data?.columns ?? []).map((column) => [
                    column.name ?? '-',
                    column.type ?? '-',
                    column.nullable ?? '-',
                    column.key ?? '-',
                    column.defaultValue || '-',
                    column.comment || '-',
                  ])}
                  empty="暂无 Schema 信息"
                />
              ) : activeDetail === 'snapshots' ? (
                snapshotRows.length ? (
                  <SnapshotTable
                    rows={snapshotRows}
                    onOpenLineage={openSnapshotLineage}
                    onOpenManifest={(manifestListName) => openFile(`manifest/${manifestListName}`)}
                  />
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
                    {snapshots.data?.message || '暂无快照信息'}
                  </div>
                )
              ) : activeDetail === 'files' ? (
                <TableFilesPanel
                  files={files.data}
                  loading={files.isFetching}
                  onChangePath={(nextPath) => {
                    setFilesPath(nextPath);
                    setFilesPage(1);
                    clearDrilldown();
                  }}
                  onChangePage={setFilesPage}
                  onOpenFile={openFile}
                />
              ) : activeDetail === 'preview' ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-border-subtle bg-white p-3 shadow-sm">
                    <div className="mb-2.5 flex items-center justify-between gap-3">
                      <div className="text-xs font-bold text-slate-700">常用语句</div>
                      <div className="text-[10px] font-medium text-slate-400">自动填入当前 Catalog / Database / Table</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {[
                        {
                          label: '查询前 100 行',
                          sql: `SELECT * FROM ${quoteFlinkIdentifier(catalog?.catalogName ?? '')}.${quoteFlinkIdentifier(resolvedDatabase)}.${quoteFlinkIdentifier(resolvedTable)} LIMIT 100;`,
                        },
                        {
                          label: '统计行数',
                          sql: `SELECT COUNT(*) AS row_count FROM ${quoteFlinkIdentifier(catalog?.catalogName ?? '')}.${quoteFlinkIdentifier(resolvedDatabase)}.${quoteFlinkIdentifier(resolvedTable)};`,
                        },
                        {
                          label: '查看表结构',
                          sql: `DESCRIBE ${quoteFlinkIdentifier(resolvedTable)};`,
                        },
                        {
                          label: '查看建表语句',
                          sql: `SHOW CREATE TABLE ${quoteFlinkIdentifier(resolvedTable)};`,
                        },
                      ].map((template) => (
                        <Button key={template.label} size="sm" variant="secondary" className="h-8 rounded-md px-2.5 text-[11px]" onClick={() => setSqlDraft(template.sql)}>
                          {template.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                  <div className="overflow-hidden rounded-xl border border-border-subtle bg-white shadow-sm">
                    <div className="border-b border-border-subtle bg-slate-50/70 px-3 py-2 text-xs font-bold text-slate-600">Flink SQL</div>
                    <div className="p-3">
                      <Textarea
                        label="SQL 编辑器"
                        value={sqlDraft}
                        onChange={(event) => setSqlDraft(event.target.value)}
                        rows={6}
                        spellCheck={false}
                        className="min-h-36 resize-y border-0 bg-slate-950 px-3 py-3 font-mono text-xs leading-5 text-slate-100 focus:ring-2 focus:ring-primary/30"
                        placeholder="输入只读 Flink SQL 查询"
                        hint="支持 SELECT、WITH、SHOW、DESCRIBE 和 EXPLAIN；每次最多读取 200 行。"
                      />
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-medium text-slate-400">
                          当前对象：{catalog?.catalogName}.{resolvedDatabase}.{resolvedTable}
                        </div>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={sqlQuery.isPending || !sqlDraft.trim()}
                          onClick={() => void sqlQuery.mutateAsync(sqlDraft).catch(() => undefined)}
                        >
                          {sqlQuery.isPending ? '执行中…' : '执行 SQL'}
                        </Button>
                      </div>
                    </div>
                  </div>
                  <section className="overflow-hidden rounded-xl border border-border-subtle bg-white shadow-sm">
                    <div className="flex items-center justify-between gap-3 border-b border-border-subtle bg-slate-50/70 px-3 py-2">
                      <div className="text-xs font-bold text-slate-700">查询结果</div>
                      {previewQueried ? (
                        <div className="text-[11px] font-medium text-slate-400">
                          {previewRows.length} 行{currentPreview?.truncated ? ' · 已达到结果上限' : ''}
                        </div>
                      ) : null}
                    </div>
                    <div className="p-3">
                      {previewRows.length ? (() => {
                        const onlyColumn = previewColumns[0]?.name;
                        const typedRows = previewRows as Array<Record<string, unknown>>;
                        const onlyValue: unknown = onlyColumn ? typedRows[0]?.[onlyColumn] : undefined;
                        const longSingleCell = previewRows.length === 1 && previewColumns.length === 1 && typeof onlyValue === 'string' && onlyValue.length > 120;
                        return longSingleCell ? (
                          <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-5 text-slate-100">{onlyValue}</pre>
                        ) : (
                          <ObjectTable
                            columns={previewColumns.map((column) => column.name ?? '-')}
                            rows={previewRows as Array<Record<string, unknown>>}
                          />
                        );
                      })() : (
                        <div className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm font-medium text-slate-400">
                          {previewQueried ? '查询完成，没有返回数据行' : '选择常用语句或输入 SQL 后执行查询'}
                        </div>
                      )}
                    </div>
                  </section>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      <ConfirmModal
        confirmLabel={deleteTable.isPending || deleteDatabase.isPending ? '删除中…' : '删除'}
        loading={deleteTable.isPending || deleteDatabase.isPending}
        description={
          pendingDelete?.type === 'table'
            ? `删除后将永久移除 Table「${pendingDelete.databaseName}.${pendingDelete.tableName}」及其数据，此操作不可恢复。大表清理可能耗时较长，请耐心等待，勿重复提交。`
            : `仅空 Database 可以删除。确认删除 Database「${pendingDelete?.databaseName ?? ''}」吗？`
        }
        onClose={() => setPendingDelete(null)}
        onConfirm={() => void handleDelete()}
        open={Boolean(pendingDelete)}
        title={pendingDelete?.type === 'table' ? '删除 Paimon Table' : '删除 Paimon Database'}
        tone="danger"
      />
    </>
  );
}
