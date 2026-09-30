'use client';

import { ResourceNameCell } from '@/features/resource-center/components/resource-name-cell';

import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Activity, Pencil, Search, Server, Trash2 } from 'lucide-react';
import { Button, ConfirmModal, Field, Modal, Select, Textarea } from '@/components/ui';
import { ConnectionStatusBadge } from '@/features/resource-center/components/connection-status-badge';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import { ResourcePanelSkeleton } from '@/features/resource-center/components/resource-panel-skeleton';
import {
  checkServerConnection,
  createServerConnection,
  deleteServerConnection,
  listServerConnections,
  getListServerConnectionsQueryKey,
  type ServerConnectionRequest,
  type ServerConnectionResponse,
  updateServerConnection,
} from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from '@/lib/toast';

type ServerConnectionForm = ServerConnectionRequest & {
  authType: 'PASSWORD' | 'PRIVATE_KEY';
  port: number;
};

const emptyForm: ServerConnectionForm = {
  connectionName: '', host: '', port: 22, username: '', authType: 'PASSWORD',
  password: '', privateKey: '', passphrase: '', knownHosts: '', description: '',
};

export function ServerConnectionsPanel() {
  const query = useQuery({ queryKey: getListServerConnectionsQueryKey(), queryFn: listServerConnections });
  const createMutation = useMutation({ mutationFn: (data: ServerConnectionRequest) => createServerConnection(data) });
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: ServerConnectionRequest }) => updateServerConnection(id, data),
  });
  const deleteMutation = useMutation({ mutationFn: (id: number) => deleteServerConnection(id) });
  const checkMutation = useMutation({ mutationFn: (id: number) => checkServerConnection(id) });
  const rows = useMemo(() => query.data?.list ?? [], [query.data?.list]);
  const [keyword, setKeyword] = useState('');
  const [form, setForm] = useState<ServerConnectionForm>(emptyForm);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ServerConnectionResponse | null>(null);
  const [deleting, setDeleting] = useState<ServerConnectionResponse | null>(null);
  const filteredRows = useMemo(() => {
    const value = keyword.trim().toLowerCase();
    return value ? rows.filter((row) => [row.connectionName, row.host, row.username, row.description].join(' ').toLowerCase().includes(value)) : rows;
  }, [keyword, rows]);
  const saving = createMutation.isPending || updateMutation.isPending;

  function edit(row: ServerConnectionResponse) {
    setForm({
      connectionName: row.connectionName ?? '', host: row.host ?? '', port: row.port ?? 22, username: row.username ?? '',
      authType: row.authType === 'PRIVATE_KEY' ? 'PRIVATE_KEY' : 'PASSWORD', password: '', privateKey: '', passphrase: '', knownHosts: row.knownHosts ?? '',
      description: row.description ?? '',
    });
    setEditing(row);
  }

  async function save() {
    try {
      if (editing?.id) await updateMutation.mutateAsync({ id: editing.id, data: form });
      else await createMutation.mutateAsync(form);
      toast.success(`服务器连接「${form.connectionName}」已保存`);
      setCreating(false); setEditing(null); setForm(emptyForm);
      await query.refetch();
    } catch (error) { toast.error(getErrorMessage(error, '保存服务器连接失败')); }
  }

  async function check(row: ServerConnectionResponse) {
    if (!row.id) return;
    try {
      const ok = await checkMutation.mutateAsync(row.id);
      await query.refetch();
      if (ok) toast.success(`服务器「${row.connectionName}」SSH 连通正常`);
      else toast.error(`服务器「${row.connectionName}」SSH 连接失败`);
    } catch (error) { toast.error(getErrorMessage(error, '检测 SSH 连接失败')); }
  }

  async function remove() {
    if (!deleting?.id) return;
    try {
      await deleteMutation.mutateAsync(deleting.id);
      toast.success(`服务器连接「${deleting.connectionName}」已删除`);
      setDeleting(null); await query.refetch();
    } catch (error) { toast.error(getErrorMessage(error, '删除服务器连接失败')); }
  }

  if (!query.data && query.isLoading) return <ResourcePanelSkeleton />;
  return (
    <div className="overflow-hidden border border-border-subtle bg-white">
      <div className="flex items-start justify-between border-b border-border-subtle bg-gradient-to-br from-slate-50 to-white px-5 py-5">
        <div><div className="flex items-center gap-2"><Server className="h-5 w-5 text-primary" /><h3 className="text-lg font-bold">服务器连接</h3></div>
          <p className="mt-1 text-sm text-muted-foreground">维护 Shell 作业及任务调度使用的 SSH 服务器与加密凭据。</p></div>
        <Button size="sm" onClick={() => { setForm(emptyForm); setCreating(true); }}>添加服务器</Button>
      </div>
      <div className="border-b p-4"><div className="relative max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input className="h-9 w-full rounded-lg border pl-9 pr-3 text-sm" placeholder="搜索服务器" value={keyword} onChange={(event) => setKeyword(event.target.value)} /></div></div>
      <div className="grid grid-cols-[1fr_1fr_0.5fr_0.8fr_0.7fr_10rem] gap-4 border-b bg-slate-50 px-5 py-2 text-xs font-semibold text-slate-500"><span>名称</span><span>地址</span><span>端口</span><span>用户/认证</span><span>状态</span><span className="text-right">操作</span></div>
      {filteredRows.map((row) => <div key={row.id} onClick={() => edit(row)} className="grid cursor-pointer grid-cols-[1fr_1fr_0.5fr_0.8fr_0.7fr_10rem] items-center gap-4 border-b px-5 py-3 text-sm hover:bg-slate-50">
        <ResourceNameCell name={row.connectionName} description={row.description} /><span className="break-all">{row.host}</span><span>{row.port}</span><span>{row.username} · {row.authType === 'PRIVATE_KEY' ? '私钥' : '密码'}</span><span className="justify-self-start"><ConnectionStatusBadge status={row.connectionStatus === 'ACTIVE' ? '可用' : row.connectionStatus === 'UNREACHABLE' ? '不可用' : '未检测'} /></span>
        <span className="flex justify-end gap-2"><ResourceActionButton label="测试" onClick={(event) => { event.stopPropagation(); void check(row); }}><Activity className="h-3.5 w-3.5" /></ResourceActionButton><ResourceActionButton label="编辑" onClick={(event) => { event.stopPropagation(); edit(row); }}><Pencil className="h-3.5 w-3.5" /></ResourceActionButton><ResourceActionButton label="删除" tone="danger" onClick={(event) => { event.stopPropagation(); setDeleting(row); }}><Trash2 className="h-3.5 w-3.5" /></ResourceActionButton></span>
      </div>)}
      {!filteredRows.length ? <div className="p-10 text-center text-sm text-muted-foreground">暂无服务器连接</div> : null}
      <ServerConnectionModal open={creating || Boolean(editing)} editing={Boolean(editing)} form={form} setForm={setForm} saving={saving} onClose={() => { setCreating(false); setEditing(null); }} onSave={save} />
      <ConfirmModal open={Boolean(deleting)} title="删除服务器连接" description={`确认删除「${deleting?.connectionName ?? ''}」？被 Shell 作业或调度节点引用时将禁止删除。`} confirmLabel="删除" tone="danger" onClose={() => setDeleting(null)} onConfirm={remove} />
    </div>
  );
}

function ServerConnectionModal({ open, editing, form, setForm, saving, onClose, onSave }: { open: boolean; editing: boolean; form: ServerConnectionForm; setForm: (value: ServerConnectionForm) => void; saving: boolean; onClose: () => void; onSave: () => void }) {
  return <Modal open={open} onOpenChange={(value) => { if (!value) onClose(); }} title={editing ? '编辑服务器连接' : '添加服务器连接'} submitLabel={saving ? '保存中' : '保存'} disabled={saving} onSubmit={onSave}>
    <div className="space-y-4"><Field label="连接名称" required value={form.connectionName} onChange={(event) => setForm({ ...form, connectionName: event.target.value })} /><div className="grid grid-cols-[1fr_8rem] gap-4"><Field label="服务器地址" required value={form.host} onChange={(event) => setForm({ ...form, host: event.target.value })} /><Field label="SSH 端口" type="number" value={form.port} onChange={(event) => setForm({ ...form, port: Number(event.target.value) })} /></div><Field label="登录用户" required value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} />
      <div><span className="mb-1.5 block text-xs font-semibold text-muted-foreground">认证方式</span><Select value={form.authType} onValueChange={(value) => setForm({ ...form, authType: value as ServerConnectionForm['authType'] })} options={[{ label: '密码', value: 'PASSWORD' }, { label: 'SSH 私钥', value: 'PRIVATE_KEY' }]} /></div>
      {form.authType === 'PASSWORD' ? <Field label={editing ? '密码（留空保持不变）' : '密码'} type="password" required={!editing} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /> : <><Textarea label={editing ? 'SSH 私钥（留空保持不变）' : 'SSH 私钥'} required={!editing} rows={7} value={form.privateKey} onChange={(event) => setForm({ ...form, privateKey: event.target.value })} /><Field label="私钥口令（可选）" type="password" value={form.passphrase} onChange={(event) => setForm({ ...form, passphrase: event.target.value })} /></>}
      <Textarea label="Known Hosts（可选）" hint="可粘贴 ssh-keyscan 输出；配置后严格校验主机密钥。" rows={3} value={form.knownHosts} onChange={(event) => setForm({ ...form, knownHosts: event.target.value })} /><Field label="描述" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} />
    </div></Modal>;
}
