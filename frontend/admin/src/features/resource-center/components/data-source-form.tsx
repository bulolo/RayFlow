'use client';

import { type DataSourceConnectionRequest, type DataSourceConnectionResponse, useCheckDataSourceDraft } from '@/shared/api';
import { Activity } from 'lucide-react';
import Image from 'next/image';
import { useState } from 'react';
import { Button, Field, Modal, SelectField, Textarea } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';

export type DataSourceEngine = DataSourceConnectionRequest['engine'];

export const dataSourceTypes = [
  { label: 'MySQL', value: 'MYSQL', port: 3306, logo: 'mysql' },
  { label: 'SQL Server', value: 'SQLSERVER', port: 1433, logo: 'sql-server' },
  { label: 'PostgreSQL', value: 'POSTGRESQL', port: 5432, logo: 'postgresql' },
  { label: 'MongoDB', value: 'MONGODB', port: 27017, logo: 'mongodb' },
  { label: 'StarRocks', value: 'STARROCKS', port: 9030, logo: 'starrocks' },
  { label: 'Doris', value: 'DORIS', port: 9030, logo: 'doris' },
] as const satisfies ReadonlyArray<{ label: string; value: DataSourceEngine; port: number; logo: string }>;

export function dataSourceTypeLabel(engine?: DataSourceEngine) {
  return dataSourceTypes.find((option) => option.value === engine)?.label ?? '—';
}

export function DataSourceIcon({ engine }: { engine?: DataSourceEngine }) {
  const logo = dataSourceTypes.find((type) => type.value === engine)?.logo;
  return logo ? <Image src={`/logos/databases/${logo}.svg`} alt="" width={22} height={22} className="shrink-0 object-contain" unoptimized /> : null;
}

export function emptyDataSourceForm(engine: DataSourceEngine): DataSourceConnectionRequest {
  return {
    engine,
    address: '',
    connectionName: '',
    port: dataSourceTypes.find((type) => type.value === engine)?.port,
    databaseName: engine === 'STARROCKS' ? 'scm' : undefined,
    status: 'ACTIVE',
    tls: false,
  };
}

export function dataSourceForm(row: DataSourceConnectionResponse): DataSourceConnectionRequest {
  return {
    ...emptyDataSourceForm(row.engine ?? 'MYSQL'),
    connectionName: row.connectionName ?? '',
    address: row.address ?? '',
    port: row.port,
    databaseName: row.databaseName ?? '',
    namespaceName: row.namespaceName ?? '',
    username: row.username ?? '',
    status: row.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    tls: row.tls ?? false,
    description: row.description ?? '',
  };
}

export function DataSourceForm({ form, editing, types, canTest, saving, onChange, onClose, onSave }: {
  form: DataSourceConnectionRequest;
  editing?: DataSourceConnectionResponse;
  types: Array<{ value: DataSourceEngine; label: string }>;
  canTest: boolean;
  saving: boolean;
  onChange: (form: DataSourceConnectionRequest) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const checkDraft = useCheckDataSourceDraft();
  const checking = checkDraft.isPending;
  const [checked, setChecked] = useState<{ form: DataSourceConnectionRequest; reachable: boolean; message: string }>();
  const result = checked?.form === form ? checked : undefined;
  const mongo = form.engine === 'MONGODB';
  const starrocks = form.engine === 'STARROCKS';
  const useMongoUri = mongo && /^mongodb(?:\+srv)?:\/\//.test(form.address);
  const needsDatabase = form.engine === 'SQLSERVER' || form.engine === 'POSTGRESQL';
  const doris = form.engine === 'DORIS';
  const usesNamespace = mongo || needsDatabase || doris;
  const validPort = useMongoUri || (Number.isInteger(form.port) && (form.port ?? 0) >= 1 && (form.port ?? 0) <= 65535);
  const valid = Boolean(form.connectionName.trim() && form.address.trim() && validPort
    && (mongo || form.username?.trim()) && (!needsDatabase || form.databaseName?.trim()));
  const typeOptions = (editing ? [{ value: form.engine, label: dataSourceTypeLabel(form.engine) }] : types)
    .map((option) => ({ ...option, icon: <DataSourceIcon engine={option.value} /> }));

  async function testConnection() {
    setChecked(undefined);
    try {
      const result = await checkDraft.mutateAsync({ data: form, params: editing?.id == null ? undefined : { id: editing.id } });
      setChecked({ form, reachable: result.reachable === true, message: result.message || (result.reachable ? '连接成功' : '连接失败') });
    } catch (error) {
      setChecked({ form, reachable: false, message: getErrorMessage(error, '检测数据源失败') });
    }
  }

  return (
    <Modal
      open
      title={editing ? `编辑 ${editing.connectionName ?? '数据源'}` : '新建数据源'}
      onOpenChange={(open) => { if (!open) onClose(); }}
      onSubmit={onSave}
      submitLabel="保存"
      submitLoading={saving}
      submitDisabled={!valid || checking}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField label="类型" value={form.engine} options={typeOptions}
          disabled={Boolean(editing)}
          onValueChange={(value) => {
            const selected = dataSourceTypes.find((type) => type.value === value);
            if (selected) onChange({ ...emptyDataSourceForm(selected.value), connectionName: form.connectionName });
          }} />
        <Field label="名称" required value={form.connectionName} onChange={(event) => onChange({ ...form, connectionName: event.target.value })} />
        <Field label={mongo ? '主机或 MongoDB URI' : starrocks || form.engine === 'DORIS' ? 'FE 地址' : '主机'} required value={form.address}
          placeholder={mongo ? 'mongodb+srv://cluster.example.com' : 'db.example.com'}
          onChange={(event) => onChange({ ...form, address: event.target.value })} />
        <Field label="端口" type="number" min={1} max={65535} required={!useMongoUri} disabled={useMongoUri} value={form.port ?? ''}
          onChange={(event) => onChange({ ...form, port: event.target.value === '' ? undefined : Number(event.target.value) })} />
        <Field label="用户名" required={!mongo} value={form.username ?? ''} autoComplete="off"
          onChange={(event) => onChange({ ...form, username: event.target.value })} />
        <Field label="密码" type="password" autoComplete="new-password" value={form.password ?? ''}
          placeholder={editing?.passwordConfigured ? '留空沿用已保存的密码' : undefined}
          hint={editing?.passwordConfigured ? '修改连接地址或端口时需重新填写密码。' : undefined}
          onChange={(event) => onChange({ ...form, password: event.target.value })} />
        <Field label="默认数据库" required={needsDatabase} value={form.databaseName ?? ''}
          onChange={(event) => onChange({ ...form, databaseName: event.target.value })} />
        {usesNamespace ? <Field label={mongo ? '认证库' : doris ? '默认 Catalog' : '默认 Schema'} value={form.namespaceName ?? ''}
          placeholder={mongo ? 'admin' : doris ? 'internal' : form.engine === 'POSTGRESQL' ? 'public' : 'dbo'}
          onChange={(event) => onChange({ ...form, namespaceName: event.target.value })} /> : null}
        <SelectField label="启用状态" value={form.status ?? 'ACTIVE'}
          options={[{ label: '启用', value: 'ACTIVE' }, { label: '停用', value: 'INACTIVE' }]}
          onValueChange={(value) => onChange({ ...form, status: value === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE' })} />
        {!starrocks ? <label className="flex items-center gap-2 text-sm font-semibold text-slate-700">
          <input type="checkbox" checked={form.tls || form.address.startsWith('mongodb+srv://')}
            disabled={form.address.startsWith('mongodb+srv://')}
            onChange={(event) => onChange({ ...form, tls: event.target.checked })} />
          使用 TLS 并校验证书
        </label> : null}
        <div className="sm:col-span-2">
          <Textarea label="描述" value={form.description ?? ''} maxLength={512}
            onChange={(event) => onChange({ ...form, description: event.target.value })} />
        </div>
      </div>
      {canTest ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" type="button" disabled={!valid || checking || saving} onClick={() => void testConnection()}>
            <Activity className="h-3.5 w-3.5" />{checking ? '检测中' : '测试连接'}
          </Button>
          <span role="status" className={result ? result.reachable ? 'text-xs text-emerald-700' : 'text-xs text-rose-700' : 'text-xs text-muted-foreground'}>
            {result?.message ?? '从平台后端检测当前配置'}
          </span>
        </div>
      ) : null}
    </Modal>
  );
}
