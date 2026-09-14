'use client';

import { type MouseEvent as ReactMouseEvent, type ReactNode, useEffect, useEffectEvent, useState } from 'react';
import { ChevronLeft, Columns3, Database, Eye, File, FileText, Folder, FolderTree, History, Info, RefreshCw, Table2, Trash2 } from 'lucide-react';
import {
  ApiError,
  type PaimonCatalogResponse,
  type PaimonSnapshotLineageResponse,
  type PaimonTableFileContentResponse,
  type PaimonTableDefinitionResponse,
  type PaimonTableFilesResponse,
  useDeletePaimonDatabase,
  useDeletePaimonTable,
  useGetPaimonTableDefinition,
  useGetPaimonTableFileContent,
  useGetPaimonTableSchema,
  useGetPaimonSnapshotLineage,
  useListPaimonDatabases,
  useListPaimonTableFiles,
  useListPaimonTableSnapshots,
  useListPaimonTables,
  usePreviewPaimonTable,
} from '@/shared/api';
import { Button, ConfirmModal, Tooltip } from '@/components/ui';
import { ObjectTable, SimpleTable } from '@/features/resource-center/components/resource-data-table';
import { ResourceDefinitionCard } from '@/features/resource-center/components/resource-definition-card';
import { formatBytes, formatDateTime } from '@/shared/domain/resource-format';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

export function PaimonBrowserSection({ catalog }: { catalog?: PaimonCatalogResponse }) {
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
  const [filesPage, setFilesPage] = useState(1);
  const [selectedFilePath, setSelectedFilePath] = useState('');
  const [filePathHistory, setFilePathHistory] = useState<string[]>([]);
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<number | null>(null);
  const [treeWidth, setTreeWidth] = useState(352);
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
  const files = useListPaimonTableFiles(catalogId, resolvedDatabase, resolvedTable, { path: filesPath, page: filesPage, size: 200, ...refreshParams }, {
    query: {
      enabled: Boolean(catalogId && resolvedDatabase && resolvedTable && activeDetail === 'files'),
      retry: false,
    },
  });
  const fileContent = useGetPaimonTableFileContent(catalogId, resolvedDatabase, resolvedTable, { path: selectedFilePath }, {
    query: {
      enabled: Boolean(catalogId && resolvedDatabase && resolvedTable && selectedFilePath),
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
    || (resolvedDatabase && resolvedTable && activeDetail === 'preview' ? preview.error : null);
  const currentPreview = preview.data?.databaseName === resolvedDatabase && preview.data?.tableName === resolvedTable ? preview.data : undefined;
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
          setFilesPage(1);
          clearDrilldown();
        }
        await tables.refetch();
        toast.success(`Paimon Table「${pendingDelete.tableName}」已删除`);
      } else {
        await deleteDatabase.mutateAsync({ id: catalogId, databaseName: pendingDelete.databaseName });
        if (resolvedDatabase === pendingDelete.databaseName) {
          setSelectedDatabase('');
          setSelectedTable('');
          setFilesPath('');
          setFilesPage(1);
          clearDrilldown();
        }
        await databases.refetch();
        toast.success(`Paimon Database「${pendingDelete.databaseName}」已删除`);
      }
      setPendingDelete(null);
    } catch (error) {
      if (pendingDelete.type === 'table' && error instanceof ApiError && [0, 502, 504].includes(error.status)) {
        toast.error('删除请求连接中断或超时，后台可能仍在删除。请稍后刷新表列表确认结果，勿重复提交删除。');
        setPendingDelete(null);
        return;
      }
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

      <div className="flex min-h-0 flex-col gap-0 xl:flex-row">
        <div
          className="relative grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] border-r border-border-subtle bg-white xl:shrink-0"
          style={{ width: `min(100%, ${treeWidth}px)` }}
        >
          <Tooltip content="拖动调整库表目录宽度" side="right" className="absolute -right-1 top-0 z-20 hidden h-full w-2 xl:block">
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
                            setFilesPage(1);
                            clearDrilldown();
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
                                      setFilesPage(1);
                                      clearDrilldown();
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

        <div className="grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] bg-white">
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
                    onClick={() => switchDetail(item.key as typeof activeDetail)}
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
            {activeDetail === 'preview' ? (
              <div role="note" className="mb-3 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs leading-5 text-sky-900">
                <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                <p>此处通过 Flink SQL Gateway 查询，首次查询或大表预览可能较慢。日常查询、筛选和聚合分析建议前往「资源中心 → StarRocks 仓」（需先配置对应的 Paimon Catalog）。</p>
              </div>
            ) : null}
            {!resolvedDatabase || !resolvedTable ? (
              <div className="flex h-full min-h-[360px] items-center justify-center text-sm font-medium text-muted-foreground">请选择左侧库表。</div>
            ) : selectedFilePath ? (
              <DrilldownPanel
                title={fileContent.data?.name || selectedFilePath.split('/').pop() || '文件预览'}
                path={selectedFilePath}
                onBack={backDrilldown}
                onExit={selectedSnapshotId || filePathHistory.length ? clearDrilldown : undefined}
                exitLabel={selectedSnapshotId ? '返回快照列表' : activeDetail === 'files' ? '返回文件目录' : '返回快照列表'}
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
                {activeDetail === 'preview' ? 'Paimon 预览失败' : 'Paimon 浏览失败'}：{getErrorMessage(detailError, '请检查 Paimon Catalog 配置、后端 Paimon 依赖；预览功能还需检查内置运行时 SQL Gateway')}
              </div>
            ) : detailLoading ? (
              <div className="flex h-full min-h-[360px] items-center justify-center text-sm font-medium text-muted-foreground">正在加载 Paimon 元数据...</div>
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
                <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="text-xs font-semibold text-slate-500">此处仅用于少量数据预览，默认限制 100 行。</div>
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
        confirmLabel={deleteTable.isPending || deleteDatabase.isPending ? '删除中…' : '删除'}
        loading={deleteTable.isPending || deleteDatabase.isPending}
        description={pendingDelete?.type === 'table'
          ? `删除后将永久移除 Table「${pendingDelete.databaseName}.${pendingDelete.tableName}」及其数据，此操作不可恢复。大表清理可能耗时较长，请耐心等待，勿重复提交。`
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

function SnapshotTable({
  rows,
  onOpenLineage,
  onOpenManifest,
}: {
  rows: Array<Record<string, unknown>>;
  onOpenLineage: (snapshotId: number) => void;
  onOpenManifest: (manifestListName: string) => void;
}) {
  return (
    <div className="w-full overflow-auto rounded-lg border border-border-subtle">
      <table className="w-full min-w-[71rem] table-fixed text-left text-xs">
        <colgroup>
          <col className="w-32" />
          <col className="w-48" />
          <col className="w-52" />
          <col className="w-[28rem]" />
          <col className="w-40" />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
          <tr>
            <th className="px-3 py-2"><SnapshotColumnHeader title="快照" fields={['snapshot_id', 'schema_id', 'next_row_id']} /></th>
            <th className="px-3 py-2"><SnapshotColumnHeader title="提交信息" fields={['commit_kind', 'commit_user', 'commit_identifier']} /></th>
            <th className="px-3 py-2"><SnapshotColumnHeader title="记录统计" fields={['total_record_count', 'delta_record_count', 'changelog_record_count']} /></th>
            <th className="px-3 py-2"><SnapshotColumnHeader title="清单链路" fields={['base_manifest_list', 'delta_manifest_list', 'changelog_manifest_list', 'index_manifest']} /></th>
            <th className="px-3 py-2"><SnapshotColumnHeader title="提交时间" fields={['commit_time']} /></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle bg-white">
          {rows.map((row, index) => {
            const snapshotId = numberValue(row.snapshot_id);
            return (
              <tr key={snapshotId ?? index} className="align-top transition hover:bg-slate-50/70">
                <td className="space-y-1 px-3 py-3">
                  <SnapshotDetail label="Snapshot" field="snapshot_id" value={`#${textValue(row.snapshot_id)}`} emphasis />
                  <SnapshotDetail label="Schema" field="schema_id" value={row.schema_id} />
                  <SnapshotDetail label="Next row" field="next_row_id" value={row.next_row_id} />
                </td>
                <td className="space-y-1 px-3 py-3">
                  <SnapshotDetail label="类型" field="commit_kind" value={row.commit_kind} emphasis />
                  <SnapshotDetail label="用户" field="commit_user" value={row.commit_user} />
                  <SnapshotDetail label="标识" field="commit_identifier" value={row.commit_identifier} />
                </td>
                <td className="space-y-1 px-3 py-3">
                  <SnapshotCount label="总记录" value={row.total_record_count} />
                  <SnapshotCount label="本次增量" value={row.delta_record_count} snapshotId={snapshotId} onOpen={onOpenLineage} />
                  <SnapshotCount label="变更日志" value={row.changelog_record_count} snapshotId={snapshotId} onOpen={onOpenLineage} />
                </td>
                <td className="space-y-1 px-3 py-3">
                  <SnapshotManifest label="Base" value={row.base_manifest_list} onOpen={onOpenManifest} />
                  <SnapshotManifest label="Delta" value={row.delta_manifest_list} onOpen={onOpenManifest} />
                  <SnapshotManifest label="Changelog" value={row.changelog_manifest_list} onOpen={onOpenManifest} />
                  {typeof row.index_manifest === 'string' && row.index_manifest ? (
                    <SnapshotManifest label="Index" value={row.index_manifest} onOpen={onOpenManifest} />
                  ) : null}
                </td>
                <td className="align-middle px-3 py-3 font-medium text-slate-700">
                  {formatMillis(row.commit_time)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SnapshotColumnHeader({ title, fields }: { title: string; fields: string[] }) {
  return (
    <div className="leading-tight">
      <div className="font-bold text-slate-600">{title}</div>
      <div className="mt-1 flex flex-wrap gap-x-1.5 gap-y-0.5 font-mono text-[9px] font-medium text-slate-400">
        {fields.map((field) => <span key={field}>{field}</span>)}
      </div>
    </div>
  );
}

function SnapshotCount({
  label,
  value,
  snapshotId,
  onOpen,
}: {
  label: string;
  value: unknown;
  snapshotId?: number;
  onOpen?: (snapshotId: number) => void;
}) {
  const interactive = Boolean(onOpen && snapshotId !== undefined && value !== null && value !== undefined);
  const content = (
    <div className="flex h-7 min-w-0 items-center justify-between gap-3 rounded px-1 leading-tight">
      <span className="shrink-0 font-semibold text-slate-500">{label}</span>
      <span className={cn('min-w-0 truncate text-right font-mono font-bold text-slate-800', interactive && 'text-primary underline')}>
        {textValue(value)}
      </span>
    </div>
  );
  return interactive ? (
    <Tooltip asChild content="查看增量清单与变更清单完整链路">
      <button
        type="button"
        className="block w-full rounded text-left transition hover:bg-primary/5"
        onClick={() => {
          if (onOpen && snapshotId !== undefined) onOpen(snapshotId);
        }}
      >
        {content}
      </button>
    </Tooltip>
  ) : content;
}

function SnapshotManifest({
  label,
  value,
  onOpen,
}: {
  label: string;
  value: unknown;
  onOpen: (manifestListName: string) => void;
}) {
  const fileName = typeof value === 'string' ? value : '';
  return (
    <div className="grid h-7 grid-cols-[5rem_minmax(0,1fr)] items-center gap-2 rounded px-1">
      <div className="font-semibold text-slate-600">{label}</div>
      {fileName ? (
        <Tooltip asChild content={`查看 ${fileName}`}>
          <button type="button" className="block min-w-0 truncate text-left font-mono text-[11px] font-semibold text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary" onClick={() => onOpen(fileName)}>
            {fileName}
          </button>
        </Tooltip>
      ) : <span className="text-slate-400">-</span>}
    </div>
  );
}

function SnapshotDetail({
  label,
  field,
  value,
  emphasis = false,
}: {
  label: string;
  field: string;
  value: unknown;
  emphasis?: boolean;
}) {
  return (
    <div className="flex h-7 min-w-0 items-center justify-between gap-2 rounded px-1 leading-tight">
      <span className="shrink-0 font-semibold text-slate-500">{label}</span>
      <Tooltip asChild content={`${field}: ${textValue(value)}`}>
        <span className={cn('min-w-0 truncate text-right font-mono font-semibold text-slate-700', emphasis && 'text-sm font-black text-slate-900')}>
          {textValue(value)}
        </span>
      </Tooltip>
    </div>
  );
}

function textValue(value: unknown) {
  return value === null || value === undefined || value === '' ? '-' : String(value);
}

function numberValue(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function formatMillis(value: unknown) {
  const millis = validMillis(value);
  return millis === undefined ? '-' : formatDateTime(new Date(millis).toISOString());
}

function validMillis(value: unknown) {
  const millis = numberValue(value);
  if (millis === undefined || millis <= 0) return undefined;
  return Number.isNaN(new Date(millis).getTime()) ? undefined : millis;
}

function DrilldownPanel({
  title,
  path,
  exitLabel,
  onBack,
  onExit,
  children,
}: {
  title: string;
  path: string;
  exitLabel?: string;
  onBack: () => void;
  onExit?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-slate-50 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <Button size="sm" variant="ghost" className="h-8 shrink-0 px-2" onClick={onBack}>
            <ChevronLeft className="h-3.5 w-3.5" />
            返回上一级
          </Button>
          <div className="min-w-0 border-l border-slate-200 pl-3">
            <div className="truncate text-sm font-bold text-slate-900">{title}</div>
            <Tooltip asChild content={path}>
              <div className="truncate font-mono text-[11px] font-semibold text-slate-400">{path}</div>
            </Tooltip>
          </div>
        </div>
        {onExit ? <Button size="sm" variant="ghost" className="h-8 shrink-0" onClick={onExit}>{exitLabel}</Button> : null}
      </div>
      {children}
    </div>
  );
}

function SnapshotLineagePanel({
  lineage,
  error,
  loading,
  onOpenFile,
}: {
  lineage?: PaimonSnapshotLineageResponse;
  error: unknown;
  loading: boolean;
  onOpenFile: (path: string) => void;
}) {
  if (loading) {
    return <div className="flex min-h-[360px] items-center justify-center text-sm font-semibold text-slate-400">正在展开 Snapshot 清单链路...</div>;
  }
  if (error) {
    return (
      <div className="rounded-lg border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
        {getErrorMessage(error, '读取 Snapshot 清单链路失败')}
      </div>
    );
  }
  if (!lineage) return null;

  const manifestLists = lineage.manifestLists ?? [];
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Snapshot</div>
            <div className="mt-1 font-mono text-lg font-black text-slate-900">#{lineage.snapshotId}</div>
            <div className="mt-1 text-xs font-semibold text-slate-500">{lineage.databaseName}.{lineage.tableName}</div>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
            <LineageMetric label="增量记录" value={lineage.deltaRecordCount} />
            <LineageMetric label="变更记录" value={lineage.changelogRecordCount} />
            <LineageMetric label="Manifest" value={lineage.manifestCount} />
            <LineageMetric label="数据文件" value={lineage.dataFileCount} />
          </div>
        </div>
      </div>

      {manifestLists.length ? manifestLists.map((manifestList) => (
        <section key={`${manifestList.type}-${manifestList.fileName}`} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className={cn(
                    'rounded-full px-2 py-0.5 text-[10px] font-black tracking-wide',
                    manifestList.type === 'DELTA' ? 'bg-blue-100 text-blue-700' : 'bg-amber-100 text-amber-700',
                  )}>
                    {manifestList.label}
                  </span>
                  <span className="font-mono text-[11px] font-bold text-slate-500">
                    {manifestList.type === 'DELTA' ? 'deltaManifestList' : 'changelogManifestList'}
                  </span>
                  <span className="text-xs font-bold text-slate-500">Manifest List</span>
                </div>
                <div className="mt-1.5 break-all font-mono text-xs font-semibold text-slate-800">{manifestList.fileName}</div>
              </div>
              <div className="shrink-0 text-right text-[11px] font-semibold text-slate-500">
                <div>{manifestList.manifestCount ?? 0} 个 Manifest · {manifestList.dataFileCount ?? 0} 个数据文件</div>
                <div className="mt-0.5 text-slate-400">{formatBytes(manifestList.fileSize)}</div>
              </div>
            </div>
          </div>

          <div className="space-y-3 p-3">
            {(manifestList.manifests ?? []).length ? (manifestList.manifests ?? []).map((manifest, manifestIndex) => (
              <details key={manifest.fileName} className="group overflow-hidden rounded-lg border border-slate-200" open={manifestIndex === 0}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-white px-3 py-2.5 transition hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Manifest</div>
                    <Tooltip asChild content={manifest.fileName ?? '-'}>
                      <div className="truncate font-mono text-xs font-semibold text-slate-800">{manifest.fileName}</div>
                    </Tooltip>
                  </div>
                  <div className="shrink-0 text-right text-[11px] font-semibold text-slate-500">
                    <div>新增 {manifest.addedFiles ?? 0} · 删除 {manifest.deletedFiles ?? 0}</div>
                    <div className="mt-0.5 text-slate-400">{manifest.dataFiles?.length ?? 0} 个文件 · {formatBytes(manifest.fileSize)}</div>
                  </div>
                </summary>
                <div className="border-t border-slate-200 bg-slate-50/50 p-3">
                  {(manifest.dataFiles ?? []).length ? (
                    <ObjectTable
                      columns={['kind', 'partition', 'bucket', 'level', 'file_name', 'file_size', 'row_count', 'schema_id', 'sequence_range', 'external_path', 'extra_files']}
                      rows={(manifest.dataFiles ?? []).map((file) => ({
                        kind: file.kind,
                        partition: file.partition,
                        bucket: file.bucket,
                        level: file.level,
                        file_name: file.fileName,
                        file_path: file.filePath,
                        file_size: formatBytes(file.fileSize),
                        row_count: file.rowCount,
                        schema_id: file.schemaId,
                        sequence_range: file.minSequenceNumber === undefined && file.maxSequenceNumber === undefined
                          ? '-'
                          : `${file.minSequenceNumber ?? '-'} ~ ${file.maxSequenceNumber ?? '-'}`,
                        external_path: file.externalPath,
                        extra_files: file.extraFiles,
                      }))}
                      renderCell={(column, value, row) => {
                        if (column !== 'file_name' || typeof row.file_path !== 'string') return undefined;
                        return (
                          <Tooltip asChild content={`查看数据文件 ${String(value)}`}>
                            <button
                              type="button"
                              className="max-w-full truncate font-mono font-semibold text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary"
                              onClick={() => onOpenFile(row.file_path as string)}
                            >
                              {String(value)}
                            </button>
                          </Tooltip>
                        );
                      }}
                    />
                  ) : (
                    <div className="px-3 py-6 text-center text-xs font-semibold text-slate-400">该 Manifest 没有数据文件变更</div>
                  )}
                </div>
              </details>
            )) : (
              <div className="px-3 py-8 text-center text-xs font-semibold text-slate-400">该清单没有 Manifest</div>
            )}
          </div>
        </section>
      )) : (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-12 text-center text-sm font-semibold text-slate-400">
          该 Snapshot 没有增量清单或变更清单
        </div>
      )}
    </div>
  );
}

function LineageMetric({ label, value }: { label: string; value?: number }) {
  return (
    <div>
      <div className="text-slate-400">{label}</div>
      <div className="mt-0.5 font-mono text-sm font-black text-slate-800">{value ?? '-'}</div>
    </div>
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
  files,
  loading,
  onChangePath,
  onChangePage,
  onOpenFile,
}: {
  files?: PaimonTableFilesResponse;
  loading: boolean;
  onChangePath: (path: string) => void;
  onChangePage: (page: number) => void;
  onOpenFile: (path: string) => void;
}) {
  const entries = files?.entries ?? [];
  const currentPath = files?.currentPath ?? '';

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
        <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Table Path</div>
        <Tooltip asChild content={files?.tablePath}><div className="mt-1 truncate font-mono text-xs font-semibold text-slate-700">{files?.tablePath || '-'}</div></Tooltip>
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
          <table className="w-full table-fixed text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
              <tr>
                <th className="w-[30%] px-3 py-2 font-bold">名称</th>
                <th className="w-16 px-3 py-2 font-bold">类型</th>
                <th className="w-24 px-3 py-2 font-bold">大小</th>
                <th className="w-40 px-3 py-2 font-bold">修改时间</th>
                <th className="w-[30%] px-3 py-2 font-bold">路径</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle bg-white">
              {entries.map((entry) => {
                const isDirectory = entry.type === 'directory';
                const previewable = !isDirectory && isPreviewablePaimonFile(entry.path ?? entry.name ?? '');
                return (
                  <tr
                    key={entry.path}
                    className={cn((isDirectory || previewable) && 'cursor-pointer hover:bg-slate-50')}
                    onClick={() => {
                      if (isDirectory) onChangePath(entry.path ?? '');
                      else if (previewable) onOpenFile(entry.path ?? '');
                    }}
                  >
                    <Tooltip asChild content={entry.name ?? '-'}>
                      <td className="min-w-0 px-3 py-2 font-bold text-slate-800">
                        <span className="flex min-w-0 items-center gap-2 overflow-hidden">
                          {isDirectory ? <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" /> : <File className="h-3.5 w-3.5 shrink-0 text-slate-400" />}
                          {previewable ? (
                            <Eye className="h-3.5 w-3.5 shrink-0 text-blue-500" aria-label="可点击查看文件内容" />
                          ) : null}
                          <span className="truncate">{entry.name ?? '-'}</span>
                        </span>
                      </td>
                    </Tooltip>
                    <td className="px-3 py-2 font-medium text-slate-600">{isDirectory ? '目录' : '文件'}</td>
                    <td className="px-3 py-2 font-medium text-slate-600">{isDirectory ? '-' : formatBytes(entry.size)}</td>
                    <td className="px-3 py-2 font-medium text-slate-600">{formatDateTime(entry.lastModified)}</td>
                    <Tooltip asChild content={entry.path ?? ''}><td className="truncate px-3 py-2 font-mono text-[11px] font-medium text-slate-500">{entry.path ?? '-'}</td></Tooltip>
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

      {(files?.page ?? 1) > 1 || files?.hasMore ? (
        <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <span className="text-xs font-semibold text-slate-500">
            第 {files?.page ?? 1} 页，每页 {files?.pageSize ?? 200} 项
          </span>
          <div className="flex gap-2">
            <Button size="sm" disabled={loading || (files?.page ?? 1) <= 1} onClick={() => onChangePage((files?.page ?? 1) - 1)}>上一页</Button>
            <Button size="sm" disabled={loading || !files?.hasMore} onClick={() => onChangePage((files?.page ?? 1) + 1)}>下一页</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function FileContentPreview({
  content,
  error,
  loading,
  onOpenFile,
}: {
  content?: PaimonTableFileContentResponse;
  error?: unknown;
  loading: boolean;
  onOpenFile: (path: string) => void;
}) {
  if (loading) {
    return <div className="flex min-h-[360px] items-center justify-center rounded-lg border border-border-subtle bg-slate-50 px-4 py-6 text-sm font-medium text-slate-500">正在读取文件内容...</div>;
  }
  if (error) {
    return <div className="flex min-h-[360px] items-center justify-center rounded-lg border border-rose-100 bg-rose-50 px-4 py-6 text-sm font-semibold text-rose-700">文件预览失败：{getErrorMessage(error, '服务器内部错误')}</div>;
  }
  if (!content) {
    return <div className="flex min-h-[360px] items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm font-medium text-slate-400">暂无文件内容。</div>;
  }
  const structuredRows = content.rows ?? [];
  const structuredColumns = content.columns ?? [];
  return (
    <div className="flex min-h-[480px] flex-col overflow-hidden rounded-lg border border-border-subtle bg-white">
      <div className="flex flex-col gap-2 border-b border-border-subtle px-4 py-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-slate-900">{content.name || content.path}</div>
          <div className="mt-1 flex flex-wrap gap-2 text-[11px] font-semibold text-slate-400">
            <span>{formatBytes(content.size)}</span>
            <span>{content.contentType || 'unknown'}</span>
            {content.truncated ? <span>{structuredColumns.length ? content.message || '已截断显示' : '已截断显示前 256KB'}</span> : null}
          </div>
        </div>
      </div>
      {structuredColumns.length ? (
        <div className="min-h-0 flex-1 overflow-auto p-4">
          <ObjectTable
            columns={structuredColumns}
            rows={structuredRows}
            renderCell={(column, value, row) => {
              const childPath = paimonChildFilePath(content.contentType, column, value, row);
              if (!childPath) return undefined;
              return (
                <Tooltip asChild content={`继续查看 ${String(value)}`}>
                  <button
                    type="button"
                    className="max-w-full truncate font-mono font-semibold text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary"
                    onClick={() => onOpenFile(childPath)}
                  >
                    {String(value)}
                  </button>
                </Tooltip>
              );
            }}
          />
        </div>
      ) : content.viewable ? (
        <pre className="min-h-0 flex-1 overflow-auto bg-slate-950 p-4 text-xs leading-5 text-slate-100">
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

function paimonChildFilePath(
  contentType: string | undefined,
  column: string,
  value: unknown,
  row: Record<string, unknown>,
) {
  if (column !== 'file_name' || typeof value !== 'string' || !value) return '';
  if (contentType === 'application/x-paimon-manifest-list') return `manifest/${value}`;
  if (contentType === 'application/x-paimon-index-manifest') return `index/${value}`;
  if (contentType === 'application/x-paimon-manifest' && typeof row.file_path === 'string') return row.file_path;
  return '';
}

function isPreviewablePaimonFile(fileName: string) {
  const normalizedPath = fileName.toLowerCase();
  const normalizedName = normalizedPath.split('/').pop() ?? '';
  return normalizedName.endsWith('.parquet.index')
    || normalizedName.endsWith('.parquet')
    || normalizedName.endsWith('.json')
    || normalizedName.endsWith('.txt')
    || normalizedName.endsWith('.csv')
    || normalizedName.endsWith('.log')
    || normalizedName.endsWith('.yaml')
    || normalizedName.endsWith('.yml')
    || (normalizedPath.startsWith('schema/') && /^schema-\d+$/.test(normalizedName))
    || (normalizedPath.startsWith('snapshot/') && /^snapshot-\d+$/.test(normalizedName))
    || (normalizedPath.startsWith('snapshot/') && (normalizedName === 'latest' || normalizedName === 'earliest'))
    || (normalizedPath.startsWith('consumer/') && normalizedName.startsWith('consumer-'))
    || (normalizedPath.startsWith('manifest/') && normalizedName.startsWith('manifest-'))
    || (normalizedPath.startsWith('manifest/') && normalizedName.startsWith('index-manifest-'))
    || (normalizedPath.startsWith('index/') && normalizedName.startsWith('index-'));
}
