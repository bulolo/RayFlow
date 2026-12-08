'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight, Database, Eye, FolderOpen, RefreshCw, Search, Table2 } from 'lucide-react';
import {
  type DataSourceConnectionResponse,
  useGetDataSourceObjectDefinition,
  useGetDataSourceObjectDetails,
  useListDataSourceNamespaces,
  useListDataSourceObjects,
  usePreviewDataSourceObject,
} from '@/shared/api';
import { Button, Tooltip } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import { hasWorkspacePermission, useWorkspacePermissions } from '@/shared/auth/workspace-permissions';
import { useTenantStore } from '@/stores/tenant-store';
import { ObjectTable, SimpleTable } from './resource-data-table';

const tabLabels = { schema: '结构', definition: '定义', indexes: '索引', preview: '数据预览' };
type Tab = keyof typeof tabLabels;

function namespaceKey(catalog: string, schema?: string) {
  return JSON.stringify([catalog, schema]);
}

export function DataSourceBrowser({ source }: { source: DataSourceConnectionResponse }) {
  const id = source.id ?? 0;
  const tenant = useTenantStore((state) => state.selectedTenantSlug);
  const permissions = useWorkspacePermissions();
  const canPreview = hasWorkspacePermission(permissions.data, 'data-source:query');
  const [selectedNamespace, setSelectedNamespace] = useState<string>();
  const [expanded, setExpanded] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedObject, setSelectedObject] = useState<{ namespace: string; name: string }>();
  const mongo = source.engine === 'MONGODB';
  const defaultTab = mongo ? 'preview' : 'schema';
  const [tab, setTab] = useState<Tab>(defaultTab);
  const enabled = id > 0 && source.status !== 'INACTIVE';

  const namespaces = useListDataSourceNamespaces(id, {
    query: { enabled, retry: false, queryKey: ['data-source-namespaces', tenant, id] },
  });
  const entries = (namespaces.data ?? []).flatMap(({ catalog, schema }) => catalog ? [{ catalog, schema }] : []);
  const selected = entries.find((entry) => namespaceKey(entry.catalog, entry.schema) === selectedNamespace)
    ?? entries.find(({ catalog, schema }) => {
      if (source.engine === 'DORIS') return schema === source.databaseName
        && (!source.namespaceName || catalog === source.namespaceName);
      if (schema) return catalog === source.databaseName && schema === (source.namespaceName
        || (source.engine === 'SQLSERVER' ? 'dbo' : 'public'));
      return catalog === source.databaseName;
    }) ?? entries[0];
  const catalog = selected?.catalog ?? '';
  const schema = selected?.schema;
  const currentKey = namespaceKey(catalog, schema);
  const objectName = selectedObject?.namespace === currentKey ? selectedObject.name : '';
  const objects = useListDataSourceObjects(id, { catalog, schema }, {
    query: { enabled: enabled && Boolean(catalog), retry: false, queryKey: ['data-source-objects', tenant, id, catalog, schema] },
  });
  const object = (objects.data ?? []).find((item) => item.name === objectName);
  const kind = object?.kind?.toLowerCase();
  const isView = kind?.includes('view');
  const supportsDefinition = source.engine === 'MYSQL' || source.engine === 'DORIS' || (!mongo && isView);
  const supportsIndexes = source.engine === 'DORIS'
    ? catalog === 'internal' && !isView
    : !isView || kind === 'materialized view' || source.engine === 'SQLSERVER';
  const tabs: Tab[] = [];
  if (!mongo) tabs.push('schema');
  if (supportsDefinition) tabs.push('definition');
  if (supportsIndexes) tabs.push('indexes');
  if (canPreview) tabs.push('preview');
  const activeTab = tabs.includes(tab) ? tab : tabs[0];
  const objectParams = { catalog, schema, object: objectName };
  const objectQuery = (section: Tab, active: boolean) => ({
    query: {
      enabled: enabled && Boolean(catalog && object) && active, retry: false,
      queryKey: ['data-source-detail', tenant, id, catalog, schema, objectName, section],
    },
  });
  const details = useGetDataSourceObjectDetails(id, objectParams,
    objectQuery('schema', activeTab === 'schema' || activeTab === 'indexes'));
  const definition = useGetDataSourceObjectDefinition(id, objectParams, objectQuery('definition', activeTab === 'definition'));
  const preview = usePreviewDataSourceObject(id, objectParams, objectQuery('preview', activeTab === 'preview'));

  const needle = search.trim().toLowerCase();
  const matches = (value: string) => value.toLowerCase().includes(needle);
  const matchingObjects = (objects.data ?? []).filter((item) => item.name && matches(item.name));
  const visibleEntries = entries.filter((entry) => matches([entry.catalog, entry.schema].filter(Boolean).join(' / '))
    || (namespaceKey(entry.catalog, entry.schema) === currentKey && matchingObjects.length > 0));
  const catalogs = new Map<string, typeof entries>();
  for (const entry of visibleEntries) {
    const group = catalogs.get(entry.catalog);
    if (group) group.push(entry);
    else catalogs.set(entry.catalog, [entry]);
  }
  const loadingNavigation = namespaces.isFetching || objects.isFetching;

  function chooseNamespace(key: string) {
    if (key === currentKey) {
      setExpanded(!expanded);
      return;
    }
    setSelectedNamespace(key);
    setExpanded(true);
    setSelectedObject(undefined);
    setTab(defaultTab);
  }

  function refreshMetadata() {
    void namespaces.refetch();
    if (catalog) void objects.refetch();
    if (object && (activeTab === 'schema' || activeTab === 'indexes')) void details.refetch();
    if (object && activeTab === 'definition') void definition.refetch();
  }

  if (!enabled) return <p className="p-4 text-sm text-muted-foreground">数据源已停用。</p>;

  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(9rem,35%)_minmax(0,1fr)] md:grid-cols-[minmax(14rem,19rem)_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]">
      <section className="flex min-h-0 flex-col border-b border-border-subtle md:border-b-0 md:border-r">
        <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle p-3">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-input px-2.5 focus-within:ring-1 focus-within:ring-primary">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input value={search} onChange={(event) => setSearch(event.target.value)}
              aria-label="搜索对象树" placeholder={mongo ? '搜索数据库或当前库集合' : '搜索库、Schema 或当前库表'}
              className="h-8 min-w-0 flex-1 bg-transparent text-xs outline-none" />
          </label>
          <Button type="button" size="icon" variant="ghost" aria-label="刷新元数据"
            disabled={loadingNavigation} onClick={refreshMetadata}>
            <RefreshCw className="size-4" />
          </Button>
        </div>
        <nav aria-label="数据源对象" className="min-h-0 flex-1 overflow-auto p-2">
          {namespaces.isPending && <BrowserMessage>加载数据库…</BrowserMessage>}
          {namespaces.isError && <BrowserError error={namespaces.error} />}
          {namespaces.isSuccess && !visibleEntries.length && <BrowserMessage>
            {needle ? '没有匹配的对象。' : '没有可见的数据库。'}
          </BrowserMessage>}
          {Array.from(catalogs, ([database, group]) => (
            <div key={database}>
              {group.some((entry) => entry.schema) && <div className="flex items-center gap-2 px-2 py-2 text-sm font-medium">
                <Database className="size-4 shrink-0 text-muted-foreground" />
                <Tooltip asChild content={database}><span className="truncate">{database}</span></Tooltip>
              </div>}
              {group.map(({ catalog: db, schema: ns }) => {
                const key = namespaceKey(db, ns);
                const open = key === currentKey && expanded;
                const Chevron = open ? ChevronDown : ChevronRight;
                const Icon = ns ? FolderOpen : Database;
                const visibleObjects = matches([db, ns].filter(Boolean).join(' / ')) ? (objects.data ?? []) : matchingObjects;
                return (
                  <div key={key} className={ns ? 'pl-3' : undefined}>
                    <button type="button" aria-expanded={open} onClick={() => chooseNamespace(key)}
                      className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted">
                      <Chevron className="size-3 shrink-0 text-muted-foreground" /><Icon className="size-4 shrink-0 text-muted-foreground" />
                      <Tooltip asChild content={ns ?? db}><span className="truncate">{ns ?? db}</span></Tooltip>
                    </button>
                    {open && <div className="ml-4 border-l border-border-subtle pl-2">
                      {objects.isPending && <BrowserMessage>加载对象…</BrowserMessage>}
                      {objects.isError && <BrowserError error={objects.error} />}
                      {objects.isSuccess && !visibleObjects.length && <BrowserMessage>
                        {needle ? '没有匹配的对象。' : mongo ? '没有可见的集合。' : '没有可见的表或视图。'}
                      </BrowserMessage>}
                      {visibleObjects.map((item) => item.name ? (
                        <button key={item.name} type="button" aria-pressed={objectName === item.name}
                          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
                          onClick={() => {
                            if (item.name) setSelectedObject({ namespace: key, name: item.name });
                            setTab(defaultTab);
                          }}>
                          <Table2 className="size-4 shrink-0 text-muted-foreground" />
                          <Tooltip asChild content={item.name}><span className="min-w-0 flex-1 truncate">{item.name}</span></Tooltip>
                        </button>
                      ) : null)}
                    </div>}
                  </div>
                );
              })}
            </div>
          ))}
        </nav>
      </section>

      <section className="flex min-h-0 min-w-0 flex-col">
        {!object ? <div className="m-auto flex flex-col items-center gap-2 p-4 text-sm text-muted-foreground">
          <Table2 className="size-6" />
          {mongo ? '选择集合查看索引或预览数据。' : '选择表或视图查看详情。'}
        </div> : <>
          <header className="shrink-0 border-b border-border-subtle px-4 pt-3">
            <p className="break-all text-xs text-muted-foreground">{[catalog, schema].filter(Boolean).join(' / ')}</p>
            <h3 className="mt-1 break-all text-lg font-semibold">{objectName}</h3>
            <div className="mt-2 flex flex-wrap gap-x-4" role="group" aria-label="对象详情">
              {tabs.map((key) => (
                <button key={key} type="button" aria-pressed={activeTab === key} onClick={() => setTab(key)}
                  className="border-b-2 border-transparent px-1 py-2 text-sm text-muted-foreground hover:text-foreground aria-pressed:border-primary aria-pressed:text-primary">
                  {tabLabels[key]}
                </button>
              ))}
            </div>
          </header>
          <div className="min-h-0 min-w-0 flex-1 overflow-auto p-4">
            {!activeTab && <BrowserMessage>当前账号没有可用的详情或预览权限。</BrowserMessage>}
            {(activeTab === 'schema' || activeTab === 'indexes') && <>
              {details.isPending && <BrowserMessage>加载元数据…</BrowserMessage>}
              {details.isError && <BrowserError error={details.error} />}
              {details.data && (activeTab === 'schema' ? <SimpleTable columns={['字段', '类型', '可空']} empty="没有可见的字段。"
                rows={(details.data.fields ?? []).map((field) => [
                  field.name ?? '', field.type ?? '', field.nullable == null ? '—' : field.nullable ? '是' : '否',
                ])} /> : details.data.indexes == null ? <BrowserMessage>无法读取索引，请核对数据源账号权限。</BrowserMessage>
                  : <SimpleTable columns={['索引名称']} empty="没有可见的索引。"
                    rows={details.data.indexes.map((index) => [index])} />)}
            </>}
            {activeTab === 'definition' && <>
              {definition.isPending && <BrowserMessage>加载定义…</BrowserMessage>}
              {definition.isError && <BrowserError error={definition.error} />}
              {definition.isSuccess && (definition.data?.sql
                ? <pre className="overflow-auto rounded-md border border-border-subtle bg-muted/40 p-3 text-sm">{definition.data.sql}</pre>
                : <BrowserMessage>没有可见的定义。</BrowserMessage>)}
            </>}
            {activeTab === 'preview' && <>
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-xs text-muted-foreground"><Eye className="size-4 shrink-0" />只读预览，最多 100 {mongo ? '个文档' : '行'}，长内容会截断。</p>
                <Button type="button" variant="secondary" size="sm" disabled={preview.isFetching} onClick={() => void preview.refetch()}>
                  <RefreshCw className="size-4" />刷新预览
                </Button>
              </div>
              {preview.isPending && <BrowserMessage>读取数据…</BrowserMessage>}
              {preview.isError && <BrowserError error={preview.error} />}
              {preview.data && (mongo ? (
                preview.data.documents?.length ? <div className="space-y-2">
                  {preview.data.documents.map((doc, index) => (
                    <pre key={index} className="whitespace-pre-wrap break-all rounded-md border border-border-subtle bg-muted/40 p-3 text-xs">{doc}</pre>
                  ))}
                </div> : <BrowserMessage>暂无文档。</BrowserMessage>
              ) : <>
                {preview.data.columnsTruncated && <p className="mb-2 text-xs text-muted-foreground">仅显示前 100 列。</p>}
                <ObjectTable key={objectName} columns={preview.data.columns ?? []} rows={preview.data.rows ?? []} />
              </>)}
            </>}
          </div>
        </>}
      </section>
    </div>
  );
}

function BrowserMessage({ children }: { children: string }) {
  return <p className="px-2 py-2 text-xs text-muted-foreground">{children}</p>;
}

function BrowserError({ error }: { error: unknown }) {
  return <p role="alert" className="px-2 py-2 text-sm text-rose-700">{getErrorMessage(error, '读取失败，请检测连接并核对账号权限。')}</p>;
}
