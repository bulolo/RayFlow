'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button, ConfirmModal, Field, Modal, SectionHeader } from '@/components/ui';
import { cn } from '@/lib/utils';
import { usePermissionPlan } from '../hooks/use-permission-plan';
import { PERMISSION_CATALOG, changePermission } from '../lib/permission-catalog';
import { removeRole, roleNameError, type LocalRole } from '../lib/permission-model';

export function Permissions() {
  const store = usePermissionPlan();
  return <RolePermissions key={store.scopeKey ?? 'loading'} store={store} />;
}

function RolePermissions({ store }: { store: ReturnType<typeof usePermissionPlan> }) {
  const { plan, update } = store;
  const [selectedId, setSelectedId] = useState('viewer');
  const [keyword, setKeyword] = useState('');
  const [draft, setDraft] = useState<{ id?: string; name: string; description: string } | null>(null);
  const [deleting, setDeleting] = useState<LocalRole | null>(null);
  const selected = plan.roles.find((role) => role.id === selectedId) ?? plan.roles[0];
  const nameError = draft ? roleNameError(plan.roles, draft.name, draft.id) : '';
  const groups = PERMISSION_CATALOG.map((group) => ({ ...group, actions: group.actions.filter((action) => `${group.section} ${group.label} ${action.label} ${action.key}`.toLowerCase().includes(keyword.trim().toLowerCase())) })).filter((group) => group.actions.length);
  function saveRole() {
    if (!draft || nameError) return;
    const id = draft.id ?? crypto.randomUUID();
    if (update((current) => {
      const message = roleNameError(current.roles, draft.name, draft.id);
      if (message) throw new Error(message);
      if (draft.id && !current.roles.some((role) => role.id === draft.id)) throw new Error('角色已被删除，请重新选择');
      const existing = current.roles.find((role) => role.id === id);
      const role = { id, name: draft.name.trim(), description: draft.description.trim(), grants: existing?.grants ?? [] };
      return { ...current, roles: existing ? current.roles.map((item) => item.id === id ? role : item) : [...current.roles, role] };
    })) {
      setSelectedId(id);
      setDraft(null);
      toast.success('角色已加入界面演示，可到成员管理预览分配');
    }
  }
  return <div className="space-y-5">
    <SectionHeader title="角色与权限" description="创建角色、绑定权限，再到成员管理给用户分配角色。" action={<Button variant="primary" onClick={() => setDraft({ name: '', description: '' })}><Plus className="mr-1 h-4 w-4" />创建角色</Button>} />
    <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-xs leading-6 text-muted-foreground">
      <strong className="text-foreground">界面原型：</strong>仅演示角色配置与分配流程，刷新后重置，不保存到浏览器或后台，不改变现有账号身份与实际权限。平台管理和平台作业模板不在工作空间授权范围内。
      <Link href="/config-center?tab=users" className="ml-2 font-semibold text-primary underline">前往成员管理分配角色</Link>
    </div>
    <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="space-y-2">
        <p className="px-1 text-xs text-muted-foreground">角色 · {plan.roles.length}</p>
        {plan.roles.map((role) => <button key={role.id} type="button" onClick={() => setSelectedId(role.id)} className={cn('w-full rounded-xl border p-3 text-left transition', selected?.id === role.id ? 'border-primary/30 bg-primary/5' : 'border-border bg-white hover:bg-slate-50')}>
          <div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4 shrink-0" /><span className="truncate">{role.name}</span></div>
          <p className="mt-2 text-xs text-muted-foreground">{role.grants.length} 项权限 · {Object.values(plan.assignments).filter((ids) => ids.includes(role.id)).length} 个用户</p>
        </button>)}
        {!plan.roles.length && <p className="rounded-xl border border-dashed p-4 text-xs text-muted-foreground">还没有角色，请先创建。</p>}
      </aside>
      {selected ? <section className="min-w-0 rounded-xl border border-border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <div><h3 className="font-semibold">{selected.name}</h3><p className="mt-1 text-xs text-muted-foreground">{selected.description || '未填写描述'}</p></div>
          <div className="flex gap-2">
            <Button onClick={() => setDraft({ id: selected.id, name: selected.name, description: selected.description })}><Pencil className="mr-1 h-3.5 w-3.5" />编辑</Button>
            <Button onClick={() => setDeleting(selected)}><Trash2 className="mr-1 h-3.5 w-3.5" />删除</Button>
          </div>
        </div>
        <div className="space-y-4 p-4">
          <Field label="查找权限" placeholder="搜索模块、操作或权限标识" value={keyword} onChange={(event) => setKeyword(event.target.value)} />
          <p className="text-xs leading-5 text-muted-foreground">勾选仅更新当前演示。操作权限自动包含查看权限；取消查看会清除该模块其他操作。多个角色取权限并集。</p>
          {groups.map((group) => <fieldset key={group.key} className="rounded-lg border border-border p-3">
            <legend className="px-1 text-xs font-semibold">{group.section} / {group.label}</legend>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{group.actions.map((action) => <label key={action.key} className="flex cursor-pointer items-start gap-2 text-xs">
              <input type="checkbox" className="mt-0.5 accent-primary" checked={selected.grants.includes(action.key)} onChange={(event) => update((current) => ({ ...current, roles: current.roles.map((role) => role.id === selected.id ? { ...role, grants: changePermission(role.grants, action.key, event.target.checked) } : role) }))} />
              <span>{action.label}<span className="mt-0.5 block break-all text-[10px] text-muted-foreground">{action.key}</span></span>
            </label>)}</div>
          </fieldset>)}
          {!groups.length && <p className="text-sm text-muted-foreground">没有匹配的权限。</p>}
        </div>
      </section> : <div className="rounded-xl border border-dashed p-8 text-sm text-muted-foreground">创建角色后，在这里绑定权限。</div>}
    </div>
    <Modal open={Boolean(draft)} onOpenChange={(open) => { if (!open) setDraft(null); }} title={draft?.id ? '编辑角色' : '创建角色'} submitLabel="确认" submitDisabled={Boolean(nameError)} onSubmit={saveRole} size="compact">
      <div className="space-y-4"><Field label="角色名称" required maxLength={40} error={nameError} value={draft?.name ?? ''} onChange={(event) => setDraft((current) => current && { ...current, name: event.target.value })} /><Field label="角色描述" maxLength={200} value={draft?.description ?? ''} onChange={(event) => setDraft((current) => current && { ...current, description: event.target.value })} /></div>
    </Modal>
    <ConfirmModal open={Boolean(deleting)} onClose={() => setDeleting(null)} title="删除角色" description={`删除「${deleting?.name ?? ''}」？已分配给用户的角色需先在成员管理解除分配。`} onConfirm={() => { if (deleting && update((current) => removeRole(current, deleting.id))) setDeleting(null); }} />
  </div>;
}
