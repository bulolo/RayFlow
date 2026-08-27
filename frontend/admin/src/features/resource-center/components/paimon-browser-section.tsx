'use client';

import { useEffect, useEffectEvent, useState } from 'react';
import { ChevronLeft, Columns3, Database, Eye, File, FileText, Folder, FolderTree, History, RefreshCw, Table2, Trash2 } from 'lucide-react';
import {
  type PaimonCatalogResponse,
  type PaimonTableFileContentResponse,
  type PaimonTableDefinitionResponse,
  type PaimonTableFilesResponse,
  useDeletePaimonDatabase,
  useDeletePaimonTable,
  useGetPaimonTableDefinition,
  useGetPaimonTableFileContent,
  useGetPaimonTableSchema,
  useListPaimonDatabases,
  useListPaimonTableFiles,
  useListPaimonTableSnapshots,
  useListPaimonTables,
  usePreviewPaimonTable,
} from '@/shared/api';
import { Button, ConfirmModal, Modal, Tooltip } from '@/components/ui';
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
  const files = useListPaimonTableFiles(catalogId, resolvedDatabase, resolvedTable, { path: filesPath, page: filesPage, size: 200, ...refreshParams }, {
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
          setFilesPage(1);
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
          setFilesPage(1);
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
                            setFilesPage(1);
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
                                      setFilesPage(1);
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
                <ObjectTable columns={snapshotColumns} rows={snapshotRows} />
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
                  setSelectedFilePath('');
                }}
                onChangePage={setFilesPage}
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
      <Modal
        open={Boolean(selectedFilePath)}
        onOpenChange={(open) => {
          if (!open) setSelectedFilePath('');
        }}
        size="fullscreen"
        showSubmit={false}
        cancelLabel="关闭"
        title={fileContent.data?.name || selectedFilePath.split('/').pop() || '文件预览'}
        description="Paimon 物理文件内容预览"
        bodyClassName="overflow-hidden p-0 sm:p-0"
      >
        <FileContentPreview content={fileContent.data} error={fileContent.error} loading={fileContent.isFetching} />
      </Modal>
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

function FileContentPreview({ content, error, loading }: { content?: PaimonTableFileContentResponse; error?: unknown; loading: boolean }) {
  if (loading) {
    return <div className="flex h-full min-h-[65vh] items-center justify-center bg-slate-50 px-4 py-6 text-sm font-medium text-slate-500">正在读取文件内容...</div>;
  }
  if (error) {
    return <div className="flex h-full min-h-[65vh] items-center justify-center bg-rose-50 px-4 py-6 text-sm font-semibold text-rose-700">文件预览失败：{getErrorMessage(error, '服务器内部错误')}</div>;
  }
  if (!content) {
    return <div className="flex h-full min-h-[65vh] items-center justify-center px-4 py-8 text-center text-sm font-medium text-slate-400">暂无文件内容。</div>;
  }
  const structuredRows = content.rows ?? [];
  const structuredColumns = content.columns ?? [];
  return (
    <div className="flex h-full min-h-[65vh] flex-col bg-white">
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
          <ObjectTable columns={structuredColumns} rows={structuredRows} />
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
