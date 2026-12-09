'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Activity, Database, Eye, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button, ConfirmModal, Modal, Tooltip } from '@/components/ui';
import { ColumnFilterHeader } from '@/components/data-display/table-column-controls';
import { useWorkspacePermissions, hasWorkspacePermission } from '@/shared/auth/workspace-permissions';
import { useTenantStore } from '@/stores/tenant-store';
import { toast } from '@/lib/toast';
import { getErrorMessage } from '@/lib/error-message';
import { formatBackendUtcDateTime } from '@/lib/date';
import {
  type DataSourceConnectionRequest, type DataSourceConnectionResponse, type StarRocksConnectionResponse,
  useCreateDataSource, useUpdateDataSource, useDeleteDataSource,
  useCheckDataSource,
  useCreateStarRocksConnection, useUpdateStarRocksConnection, useDeleteStarRocksConnection, useCheckStarRocksConnection,
} from '@/shared/api';
import { useWorkspaceDataSources } from '@/shared/api/use-workspace-connections';
import { ResourcePanelSkeleton } from '../components/resource-panel-skeleton';
import { DataSourceIcon, dataSourceTypes, dataSourceTypeLabel } from '@/shared/ui/data-source-type';
import { DataSourceForm, dataSourceForm, emptyDataSourceForm } from '../components/data-source-form';
import { DataSourceBrowser } from '../components/data-source-browser';
import { StarRocksBrowserSection } from '../components/starrocks-connections-content';
import { StarRocksDeploymentJobsPanel } from '../components/starrocks-deployment-jobs-content';
import { SqlServerProcedureDeploymentJobs } from '../components/sqlserver-procedure-deployment-jobs';
import { normalizeStarRocksForm } from '../lib/resource-center-forms';

function rowKey(source: DataSourceConnectionResponse) {
  return `${source.engine}:${source.id}`;
}

function permissionModule(source: { engine?: string }) {
  return source.engine === 'STARROCKS' ? 'starrocks' : 'data-source';
}

function starRocksRequest(form: DataSourceConnectionRequest) {
  return normalizeStarRocksForm({
    connectionName: form.connectionName, feAddress: form.address, queryPort: form.port,
    defaultDatabase: form.databaseName, username: form.username ?? '', password: form.password,
    status: form.status, description: form.description,
    databaseSqlAllowedOperations: form.databaseSqlAllowedOperations ?? ['QUERY'],
  });
}

function starRocksConnection(source: DataSourceConnectionResponse): StarRocksConnectionResponse {
  return { id: source.id, ...starRocksRequest(dataSourceForm(source)), connectionStatus: source.connectionStatus };
}

export function DataSourcesPanel() {
  const permissions = useWorkspacePermissions();
  const queryClient = useQueryClient();
  const tenant = useTenantStore((state) => state.selectedTenantSlug);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [keyword, setKeyword] = useState('');
  const [details, setDetails] = useState<DataSourceConnectionResponse | null>(null);
  const [deploymentJobsOpen, setDeploymentJobsOpen] = useState(false);
  const [procedureDeploymentJobsOpen, setProcedureDeploymentJobsOpen] = useState(false);
  const [editing, setEditing] = useState<DataSourceConnectionResponse>();
  const [form, setForm] = useState<DataSourceConnectionRequest | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DataSourceConnectionResponse | null>(null);
  const [checking, setChecking] = useState('');
  const [saving, setSaving] = useState(false);
  const createNative = useCreateDataSource();
  const updateNative = useUpdateDataSource();
  const deleteNative = useDeleteDataSource();
  const checkNative = useCheckDataSource();
  const createStarRocks = useCreateStarRocksConnection();
  const updateStarRocks = useUpdateStarRocksConnection();
  const deleteStarRocks = useDeleteStarRocksConnection();
  const checkStarRocks = useCheckStarRocksConnection();
  const allowed = (key: string) => hasWorkspacePermission(permissions.data, key);
  const list = useWorkspaceDataSources();
  const canRead = list.canRead;
  const rows = list.data ?? [];
  const starRocksRows = rows.filter((row) => row.engine === 'STARROCKS');
  const createTypes = dataSourceTypes.filter((engine) => allowed(`${permissionModule({ engine: engine.value })}:create`));
  const requestedType = searchParams.get('tab') === 'starrocks' ? 'STARROCKS' : searchParams.get('type');
  const type = dataSourceTypes.find((option) => option.value === requestedType)?.value;
  const filtered = rows.filter((row) => (!type || type === row.engine)
    && [row.connectionName, row.address, row.databaseName, row.description].join(' ').toLowerCase().includes(keyword.trim().toLowerCase()));
  const requestedId = searchParams.get('connectionId');
  const requestedStarRocks = rows.find((row) => row.engine === 'STARROCKS' && String(row.id) === requestedId);
  const selected = details ?? requestedStarRocks;

  function setType(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (value) params.set('type', value);
    else params.delete('type');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  function openDetails(source: DataSourceConnectionResponse) {
    setDetails(source);
    if (source.engine === 'STARROCKS') {
      const params = new URLSearchParams(searchParams.toString());
      params.set('connectionId', String(source.id));
      router.replace(`${pathname}?${params}`, { scroll: false });
    }
  }

  function closeDetails() {
    setDetails(null);
    if (requestedId) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete('connectionId');
      router.replace(`${pathname}?${params}`, { scroll: false });
    }
  }

  async function reload(starrocks: boolean) {
    await list.refetch();
    if (starrocks) await queryClient.invalidateQueries({ queryKey: ['workspace-starrocks-connections', tenant] });
  }

  async function save() {
    if (!form) return;
    setSaving(true);
    try {
      if (form.engine === 'STARROCKS') {
        const data = starRocksRequest(form);
        if (editing?.id != null) await updateStarRocks.mutateAsync({ id: editing.id, data });
        else await createStarRocks.mutateAsync({ data });
      } else if (editing?.id != null) {
        await updateNative.mutateAsync({ id: editing.id, data: form });
      } else {
        await createNative.mutateAsync({ data: form });
      }
      setForm(null);
      setEditing(undefined);
      if (type && type !== form.engine) setType('');
      await reload(form.engine === 'STARROCKS');
      toast.success('数据源已保存');
    } catch (error) {
      toast.error(getErrorMessage(error, '保存数据源失败'));
    } finally {
      setSaving(false);
    }
  }

  async function check(source: DataSourceConnectionResponse) {
    if (checking || source.id == null) return;
    setChecking(rowKey(source));
    try {
      if (source.engine === 'STARROCKS') {
        if (await checkStarRocks.mutateAsync({ id: source.id })) toast.success('连接成功');
        else toast.error('连接失败');
      } else {
        const result = await checkNative.mutateAsync({ id: source.id });
        if (result.reachable) toast.success(result.message ?? '连接成功');
        else toast.error(result.message ?? '连接失败');
      }
      await reload(source.engine === 'STARROCKS');
    } catch (error) {
      toast.error(getErrorMessage(error, '检测数据源失败'));
    } finally {
      setChecking('');
    }
  }

  async function remove() {
    if (pendingDelete?.id == null) return;
    try {
      if (pendingDelete.engine === 'STARROCKS') await deleteStarRocks.mutateAsync({ id: pendingDelete.id });
      else await deleteNative.mutateAsync({ id: pendingDelete.id });
      await reload(pendingDelete.engine === 'STARROCKS');
      setPendingDelete(null);
      toast.success('数据源已删除');
    } catch (error) {
      toast.error(getErrorMessage(error, '删除数据源失败'));
    }
  }

  if (permissions.isPending || canRead && list.isPending) return <ResourcePanelSkeleton />;
  if (!canRead) return <p className="p-4 text-sm text-muted-foreground">当前账号没有数据源查看权限。</p>;

  return (
    <section className="overflow-hidden rounded-lg border border-border-subtle bg-white">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-border-subtle p-4">
        <div className="relative min-w-[min(12rem,100%)] max-w-xs flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input aria-label="搜索数据源名称或地址" placeholder="搜索名称或地址" value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20" />
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {allowed('starrocks:read') ? <Button variant="ghost" type="button" onClick={() => setDeploymentJobsOpen(true)}>
            StarRocks 部署
          </Button> : null}
          {allowed('data-source:read') ? <Button variant="ghost" type="button" onClick={() => setProcedureDeploymentJobsOpen(true)}>
            SQL Server 过程部署
          </Button> : null}
          {createTypes.length ? <Button variant="primary" type="button" onClick={() => { setEditing(undefined); setForm(emptyDataSourceForm(createTypes[0].value)); }}>
            <Plus className="h-4 w-4" />新建数据源
          </Button> : null}
        </div>
      </div>
      {list.isError ? <div className="p-4 text-sm text-rose-700">无法加载数据源 <Button type="button" size="sm" onClick={() => void list.refetch()}>重试</Button></div> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[54rem] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-muted-foreground"><tr>
              <th scope="col" className="px-4 py-3">连接</th>
              <th scope="col" className="px-2 py-2">
                <ColumnFilterHeader label="类型" activeValue={type || 'all'} onChange={(value) => setType(value === 'all' ? '' : value)}
                  options={[{ label: '全部类型', key: 'all' }, ...dataSourceTypes.map(({ label, value }) => ({
                    label, key: value, icon: <DataSourceIcon engine={value} />,
                  }))]} />
              </th>
              {['默认库', '平台检测', '最近检测', '操作'].map((heading) => <th key={heading} scope="col" className="px-4 py-3">{heading}</th>)}
            </tr></thead>
            <tbody>{filtered.map((row) => {
              const permission = permissionModule(row);
              const connected = row.connectionStatus === 'REACHABLE' || row.connectionStatus === 'ACTIVE';
              const failed = row.connectionStatus === 'UNREACHABLE';
              return (
                <tr key={rowKey(row)} className="border-t border-border-subtle align-middle">
                  <td className="max-w-64 px-4 py-3">
                    <button type="button" className="max-w-full truncate font-semibold hover:text-primary" onClick={() => openDetails(row)}>{row.connectionName}</button>
                    <Tooltip asChild content={row.address}>
                      <div className="truncate text-xs text-muted-foreground">{row.address}{row.port ? `:${row.port}` : ''}</div>
                    </Tooltip>
                  </td>
                  <td className="px-4 py-3"><span className="flex items-center gap-2">
                    <DataSourceIcon engine={row.engine} />{dataSourceTypeLabel(row.engine)}
                  </span></td>
                  <td className="px-4 py-3">{row.databaseName || '—'}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className={connected ? 'text-emerald-700' : failed ? 'text-rose-700' : 'text-muted-foreground'}>
                      {checking === rowKey(row) ? '检测中' : connected ? '已连通' : failed ? '检测失败' : '未检测'}
                    </span>
                    {row.status === 'INACTIVE' ? <span className="ml-2 text-xs text-muted-foreground">已停用</span> : null}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-xs text-muted-foreground">{row.checkedAt ? formatBackendUtcDateTime(row.checkedAt) : '—'}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <Button type="button" size="icon" variant="ghost" title="浏览" onClick={() => openDetails(row)}><Eye className="h-4 w-4" /></Button>
                    {allowed(`${permission}:test`) ? <Button type="button" size="icon" variant="ghost" title="测试连接" disabled={Boolean(checking) || row.status === 'INACTIVE'} onClick={() => void check(row)}><Activity className="h-4 w-4" /></Button> : null}
                    {allowed(`${permission}:update`) ? <Button type="button" size="icon" variant="ghost" title="编辑" onClick={() => { setEditing(row); setForm(dataSourceForm(row)); }}><Pencil className="h-4 w-4" /></Button> : null}
                    {allowed(`${permission}:delete`) ? <Button type="button" size="icon" variant="ghost" title="删除" onClick={() => setPendingDelete(row)}><Trash2 className="h-4 w-4" /></Button> : null}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
          {!filtered.length ? <p className="p-8 text-center text-sm text-muted-foreground">没有匹配的数据源。</p> : null}
        </div>
      )}
      {selected ? <DataSourceDetails key={rowKey(selected)} selected={selected} sources={starRocksRows} onClose={closeDetails} /> : null}
      {deploymentJobsOpen ? <Modal open onOpenChange={setDeploymentJobsOpen} title="StarRocks 部署" size="fullscreen" showSubmit={false} cancelLabel="关闭">
        <StarRocksDeploymentJobsPanel connections={starRocksRows.map(starRocksConnection)} />
      </Modal> : null}
      {procedureDeploymentJobsOpen ? <Modal open onOpenChange={setProcedureDeploymentJobsOpen} title="SQL Server 过程部署" size="fullscreen" showSubmit={false} cancelLabel="关闭">
        <SqlServerProcedureDeploymentJobs sources={rows} canCreate={allowed('data-source:create')} canUpdate={allowed('data-source:update')} canDelete={allowed('data-source:delete')} />
      </Modal> : null}
      {form ? <DataSourceForm form={form} editing={editing} types={createTypes}
        canTest={allowed(`${permissionModule(form)}:test`)} saving={saving}
        onChange={setForm} onClose={() => setForm(null)} onSave={() => void save()} /> : null}
      <ConfirmModal open={Boolean(pendingDelete)} title="删除数据源" confirmLabel="删除" tone="danger"
        description={`删除数据源「${pendingDelete?.connectionName ?? ''}」？`}
        onClose={() => setPendingDelete(null)} onConfirm={remove} />
    </section>
  );
}

function DataSourceDetails({ selected, sources, onClose }: {
  selected: DataSourceConnectionResponse;
  sources: DataSourceConnectionResponse[];
  onClose: () => void;
}) {
  const [mode, setMode] = useState<'browser' | 'sql'>('browser');
  const [deployments, setDeployments] = useState(false);
  const isStarRocks = selected.engine === 'STARROCKS';
  return (
    <Modal open onOpenChange={(open) => { if (!open) onClose(); }} showSubmit={false} cancelLabel="关闭"
      title={selected.connectionName ?? '数据源详情'} size="fullscreen"
      bodyClassName={!deployments ? 'flex min-h-0 flex-col p-0' : undefined}
      titleExtra={isStarRocks ? <Button type="button" size="sm" variant="secondary" onClick={() => setDeployments(!deployments)}>
        {deployments ? <><Database className="h-4 w-4" />库表浏览</> : '部署作业'}
      </Button> : null}>
      {isStarRocks ? (deployments
        ? <StarRocksDeploymentJobsPanel connections={sources.map(starRocksConnection)}
          selectedConnection={starRocksConnection(selected)} />
        : <StarRocksBrowserSection connection={starRocksConnection(selected)} mode={mode} onModeChange={setMode} />)
        : <DataSourceBrowser source={selected} />}
    </Modal>
  );
}
