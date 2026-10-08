'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Button, ConfirmModal, Field, Modal, SectionHeader } from '@/components/ui';
import { cn } from '@/lib/utils';
import { usePermissionPlan } from '../hooks/use-permission-plan';
import { PERMISSION_CATALOG, PERMISSION_SECTIONS, changePermission } from '../lib/permission-catalog';
import { removeRole, roleNameError, type LocalRole } from '../lib/permission-model';

export function Permissions() {
  const store = usePermissionPlan();
  return <RolePermissions key={store.scopeKey ?? 'loading'} store={store} />;
}

function RolePermissions({ store }: { store: ReturnType<typeof usePermissionPlan> }) {
  const { plan, update } = store;
  const [selectedId, setSelectedId] = useState('viewer');
  const [keyword, setKeyword] = useState('');
  const [section, setSection] = useState<(typeof PERMISSION_SECTIONS)[number]>('开发运维');
  const [draft, setDraft] = useState<{ id?: string; name: string; description: string } | null>(null);
  const [deleting, setDeleting] = useState<LocalRole | null>(null);
  const selected = plan.roles.find((role) => role.id === selectedId) ?? plan.roles[0];
  const nameError = draft ? roleNameError(plan.roles, draft.name, draft.id) : '';
  const groups = PERMISSION_CATALOG.filter((group) => group.section === section).map((group) => ({ ...group, actions: group.actions.filter((action) => `${group.section} ${group.label} ${action.label} ${action.key}`.toLowerCase().includes(keyword.trim().toLowerCase())) })).filter((group) => group.actions.length);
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
      toast.success(draft.id ? '演示角色已更新' : '角色已加入界面演示，可到成员管理预览分配');
    }
  }
  return <div className="space-y-5">
    <SectionHeader title="角色与权限" description="预览角色权限组合，再到成员管理演示角色分配。" action={<Button variant="primary" onClick={() => setDraft({ name: '', description: '' })}><Plus className="mr-1 h-4 w-4" />创建角色</Button>} />
    <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-xs leading-6 text-muted-foreground">
      <strong className="text-foreground">界面原型：</strong>仅演示角色配置与分配流程，刷新后重置，不保存到浏览器或后台，不改变现有账号身份与实际权限。这里的管理员是工作空间角色示例；平台管理、Flink 依赖管理和平台作业模板不在此授权范围内。
      <Link href="/config-center?tab=access&accessTab=members" className="ml-2 font-semibold text-primary underline">前往成员管理分配角色</Link>
    </div>
    <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="space-y-2">
        <p className="px-1 text-xs text-muted-foreground">角色 · {plan.roles.length}</p>
        {plan.roles.map((role) => <button key={role.id} type="button" aria-label={`选择角色 ${role.name}`} aria-pressed={selected?.id === role.id} onClick={() => setSelectedId(role.id)} className={cn('w-full rounded-xl border p-3 text-left transition', selected?.id === role.id ? 'border-primary/30 bg-primary/5' : 'border-border bg-white hover:bg-slate-50')}>
          <div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4 shrink-0" /><span className="truncate">{role.name}</span></div>
          <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{role.description || '未填写描述'}</p>
          <p className="mt-2 text-xs text-muted-foreground">{role.grants.length} 项权限 · {Object.values(plan.assignments).filter((ids) => ids.includes(role.id)).length} 位成员</p>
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
          <div role="group" aria-label="权限栏目" className="flex flex-wrap gap-2 rounded-xl bg-slate-50 p-2">
            {PERMISSION_SECTIONS.map((name) => {
              const actions = PERMISSION_CATALOG.filter((group) => group.section === name).flatMap((group) => group.actions);
              const checked = actions.filter((action) => selected.grants.includes(action.key)).length;
              return <button key={name} type="button" aria-pressed={section === name} onClick={() => { setSection(name); setKeyword(''); }}
                className={cn('rounded-lg px-3 py-2 text-sm transition', section === name ? 'bg-white font-semibold text-primary shadow-sm' : 'text-muted-foreground hover:bg-white/70')}>
                {name}<span className="ml-2 text-[11px] font-normal tabular-nums">{checked}/{actions.length}</span>
              </button>;
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="text-sm font-semibold">{section}</h4><p className="mt-1 text-xs text-muted-foreground">按功能模块勾选具体操作，栏目数字表示已选 / 全部权限。</p></div>
            <Field label="查找操作" aria-label="查找当前栏目权限" placeholder={`在${section}中搜索模块或操作`} value={keyword} onChange={(event) => setKeyword(event.target.value)} />
          </div>
          <p className="text-xs leading-5 text-muted-foreground">操作权限自动包含查看权限；取消查看会清除该模块其他操作。多个角色取权限并集。</p>
          {groups.map((group) => <fieldset key={group.key} className="rounded-lg border border-border p-3">
            <legend className="px-1 text-xs font-semibold">{group.label}</legend>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{group.actions.map((action) => <label key={action.key} className="flex cursor-pointer items-start gap-2 text-xs">
              <input type="checkbox" aria-label={`${group.label}：${action.label}`} className="mt-0.5 accent-primary" checked={selected.grants.includes(action.key)} onChange={(event) => update((current) => ({ ...current, roles: current.roles.map((role) => role.id === selected.id ? { ...role, grants: changePermission(role.grants, action.key, event.target.checked) } : role) }))} />
              <span>{action.label}</span>
            </label>)}</div>
          </fieldset>)}
          {!groups.length && <p className="text-sm text-muted-foreground">当前栏目没有匹配的模块或操作。</p>}
        </div>
      </section> : <div className="rounded-xl border border-dashed p-8 text-sm text-muted-foreground">创建角色后，在这里绑定权限。</div>}
    </div>
    <Modal open={Boolean(draft)} onOpenChange={(open) => { if (!open) setDraft(null); }} title={draft?.id ? '编辑角色' : '创建角色'} submitLabel="确认" submitDisabled={Boolean(nameError)} onSubmit={saveRole} size="compact">
      <div className="space-y-4"><Field label="角色名称" required maxLength={40} error={nameError} value={draft?.name ?? ''} onChange={(event) => setDraft((current) => current && { ...current, name: event.target.value })} /><Field label="角色描述" maxLength={200} value={draft?.description ?? ''} onChange={(event) => setDraft((current) => current && { ...current, description: event.target.value })} /></div>
    </Modal>
    <ConfirmModal open={Boolean(deleting)} onClose={() => setDeleting(null)} title="删除角色" description={`删除「${deleting?.name ?? ''}」？已分配给成员的角色需先在成员管理解除分配。`} onConfirm={() => { if (deleting && update((current) => removeRole(current, deleting.id))) setDeleting(null); }} />
  </div>;
}
