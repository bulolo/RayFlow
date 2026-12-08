'use client';

import { useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  type DataSourceConnectionResponse,
  useGetDataSourceObjectDetails, useListDataSourceNamespaces, useListDataSourceObjects,
} from '@/shared/api';
import { Button, SelectField } from '@/components/ui';
import { useTenantStore } from '@/stores/tenant-store';

export function DataSourceBrowser({ source }: { source: DataSourceConnectionResponse }) {
  const id = source.id ?? 0;
  const tenant = useTenantStore((state) => state.selectedTenantSlug);
  const [namespaceKey, setNamespaceKey] = useState('');
  const [objectName, setObjectName] = useState('');
  const enabled = id > 0 && source.status !== 'INACTIVE';
  const namespaces = useListDataSourceNamespaces(id, { query: { enabled, retry: false, queryKey: ['data-source-namespaces', tenant, id] } });
  const options = (namespaces.data ?? []).map((namespace) => ({
    label: [namespace.catalog, namespace.schema].filter(Boolean).join(' / '),
    value: JSON.stringify([namespace.catalog, namespace.schema]),
    namespace,
  }));
  const selected = options.find((option) => option.value === namespaceKey)
    ?? options.find(({ namespace }) => {
      if (source.engine === 'DORIS') return namespace.schema === source.databaseName
        && (!source.namespaceName || namespace.catalog === source.namespaceName);
      if ((source.engine === 'POSTGRESQL' || source.engine === 'SQLSERVER') && source.namespaceName) return namespace.schema === source.namespaceName;
      return namespace.catalog === source.databaseName && !namespace.schema;
    })
    ?? options[0];
  const catalog = selected?.namespace.catalog ?? '';
  const schema = selected?.namespace.schema ?? undefined;
  const objects = useListDataSourceObjects(id, { catalog, schema }, {
    query: { enabled: enabled && Boolean(catalog), retry: false, queryKey: ['data-source-objects', tenant, id, catalog, schema] },
  });
  const objectExists = (objects.data ?? []).some((item) => item.name === objectName);
  const details = useGetDataSourceObjectDetails(id, { catalog, schema, object: objectName }, {
    query: { enabled: enabled && Boolean(catalog && objectName && objectExists), retry: false,
      queryKey: ['data-source-details', tenant, id, catalog, schema, objectName] },
  });
  const mongo = source.engine === 'MONGODB';
  const namespaceLabel = source.engine === 'DORIS' ? 'Catalog 和数据库' : schema ? 'Schema' : '数据库';

  if (!enabled) return <p className="text-sm text-muted-foreground">数据源已停用。</p>;

  return (
    <div className="grid min-h-[22rem] gap-4 md:grid-cols-[minmax(14rem,1fr)_minmax(0,2fr)]">
      <section className="min-w-0 rounded-lg border border-border-subtle p-3">
        <div className="flex items-end gap-1">
          <div className="min-w-0 flex-1">
            <SelectField label={namespaceLabel} value={selected?.value ?? ''} options={options}
              disabled={namespaces.isPending || !options.length}
              onValueChange={(value) => { setNamespaceKey(value); setObjectName(''); }} />
          </div>
          <Button type="button" size="icon" variant="ghost" aria-label="刷新元数据" disabled={namespaces.isFetching}
            onClick={() => { void namespaces.refetch(); if (catalog) void objects.refetch(); if (objectExists) void details.refetch(); }}>
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
        {namespaces.isError || objects.isError ? <MetadataError /> : (
          <div className="mt-3 max-h-[50vh] space-y-1 overflow-auto">
            {namespaces.isPending || (catalog && objects.isPending) ? <p className="px-2 py-3 text-sm text-muted-foreground">加载中…</p> : null}
            {(objects.data ?? []).map((item) => item.name ? (
              <button key={item.name} type="button" aria-pressed={objectName === item.name}
                className="flex w-full items-center justify-between gap-2 rounded px-2 py-2 text-left text-sm hover:bg-slate-50 aria-pressed:bg-primary/10"
                onClick={() => setObjectName(item.name ?? '')}>
                <span className="truncate">{item.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{item.kind}</span>
              </button>
            ) : null)}
            {!namespaces.isPending && (!catalog || objects.isSuccess && !objects.data?.length)
              ? <p className="px-2 py-3 text-sm text-muted-foreground">没有可见的{mongo ? '集合' : '库表'}。</p> : null}
          </div>
        )}
      </section>
      <section className="min-w-0 overflow-auto rounded-lg border border-border-subtle p-3">
        {!objectExists ? <p className="text-sm text-muted-foreground">请选择{mongo ? '集合' : '表或视图'}。</p> : <>
          <h3 className="mb-2 break-all text-sm font-semibold">{objectName}</h3>
          {details.isPending ? <p className="text-sm text-muted-foreground">加载中…</p> : null}
          {details.isError ? <MetadataError /> : null}
          {details.data && (mongo ? (
            <ul className="space-y-1 text-sm text-slate-600">{(details.data.indexes ?? []).map((index) => <li key={index}>{index}</li>)}</ul>
          ) : (
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b border-border-subtle text-xs text-muted-foreground"><th className="py-2">字段</th><th>类型</th><th>可空</th></tr></thead>
              <tbody>{(details.data.fields ?? []).map((field) => (
                <tr className="border-b border-border-subtle" key={field.name}>
                  <td className="break-all py-2 font-mono">{field.name}</td><td>{field.type}</td><td>{field.nullable == null ? '—' : field.nullable ? '是' : '否'}</td>
                </tr>
              ))}</tbody>
            </table>
          ))}
        </>}
      </section>
    </div>
  );
}

function MetadataError() {
  return <p className="mt-2 flex items-center gap-1.5 text-sm text-rose-700"><AlertTriangle className="h-4 w-4" />读取失败。请检测连接并核对账号权限。</p>;
}
