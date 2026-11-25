'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Button, ConfirmModal, Field, Modal, SectionHeader } from '@/components/ui';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/error-message';
import { changePermission, roleNameError } from '../lib/permission-model';
import { hasWorkspacePermission, useWorkspacePermissions } from '@/shared/auth/workspace-permissions';
import {
  useDeleteWorkspaceRole,
  useSaveWorkspaceRole,
  useWorkspacePermissionCatalog,
  useWorkspaceRoles,
  type WorkspaceRole,
} from '../api/workspace-roles';

type RoleDraft = { id?: number; name: string; description: string };

export function Permissions() {
  const rolesQuery = useWorkspaceRoles();
  const currentPermissions = useWorkspacePermissions();
  const catalogQuery = useWorkspacePermissionCatalog();
  const saveRole = useSaveWorkspaceRole();
  const deleteRole = useDeleteWorkspaceRole();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [section, setSection] = useState('开发运维');
  const [keyword, setKeyword] = useState('');
  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const [deleting, setDeleting] = useState<WorkspaceRole | null>(null);

  const roles = rolesQuery.data ?? [];
  const catalog = useMemo(() => catalogQuery.data ?? [], [catalogQuery.data]);
  const selected = roles.find((role) => role.id === selectedId) ?? roles[0];
  const sections = useMemo(() => [...new Set(catalog.map((module) => module.section))], [catalog]);
  const visibleModules = catalog
    .filter((module) => module.section === section)
    .map((module) => ({
      ...module,
      actions: module.actions.filter((action) =>
        `${module.label} ${action.label} ${action.key}`.toLowerCase().includes(keyword.trim().toLowerCase())),
    }))
    .filter((module) => module.actions.length > 0);
  const nameError = draft ? roleNameError(roles, draft.name, draft.id) : '';
  const canManageRoles = hasWorkspacePermission(currentPermissions.data, 'permission:role');
  const canGrantPermissions = hasWorkspacePermission(currentPermissions.data, 'permission:grant');

  async function submitRole() {
    if (!draft || nameError) return;
    const existing = roles.find((role) => role.id === draft.id);
    try {
      const saved = await saveRole.mutateAsync({
        id: draft.id,
        data: {
          name: draft.name.trim(),
          description: draft.description.trim(),
          permissionKeys: existing?.permissionKeys ?? [],
        },
      });
      setSelectedId(saved.id ?? null);
      setDraft(null);
      toast.success(draft.id ? '角色已更新' : '角色已创建');
    } catch (error) {
      toast.error(getErrorMessage(error, '保存角色失败'));
    }
  }

  async function togglePermission(key: string, checked: boolean) {
    if (!selected) return;
    const permissions = changePermission(selected.permissionKeys, key, checked);
    try {
      await saveRole.mutateAsync({
        id: selected.id,
        data: {
          name: selected.name,
          description: selected.description ?? '',
          permissionKeys: permissions,
        },
      });
    } catch (error) {
      toast.error(getErrorMessage(error, '更新角色权限失败'));
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteRole.mutateAsync(deleting.id);
      if (selectedId === deleting.id) setSelectedId(null);
      setDeleting(null);
      toast.success('角色已删除');
    } catch (error) {
      toast.error(getErrorMessage(error, '删除角色失败'));
    }
  }

  if (rolesQuery.isLoading || catalogQuery.isLoading) {
    return <div className="rounded-xl border border-border bg-white p-6 text-sm text-muted-foreground">正在加载角色和权限目录…</div>;
  }
  if (rolesQuery.isError || catalogQuery.isError) {
    return <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{getErrorMessage(rolesQuery.error ?? catalogQuery.error, '加载角色权限失败')}</div>;
  }

  return <div className="space-y-5">
    <SectionHeader title="角色与权限" description="维护工作空间角色及其权限，并在成员管理中分配角色。" action={canManageRoles ? <Button variant="primary" onClick={() => setDraft({ name: '', description: '' })}><Plus className="mr-1 h-4 w-4" />创建角色</Button> : undefined} />
    <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-xs leading-6 text-muted-foreground">
      管理角色用于创建、编辑角色信息和删除自定义角色；绑定角色权限用于修改角色可执行的操作；给成员分配角色由成员管理权限控制。管理员角色始终拥有全部权限且不可修改，预置角色不可删除，仍有成员使用的角色需先解除分配。<Link href="/config-center?tab=access&accessTab=members" className="ml-2 font-semibold text-primary underline">前往成员管理</Link>
    </div>
    <div className="grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="space-y-2">
        <p className="px-1 text-xs text-muted-foreground">角色 · {roles.length}</p>
        {roles.map((role) => <button key={role.id} type="button" aria-label={`选择角色 ${role.name}`} aria-pressed={selected?.id === role.id} onClick={() => setSelectedId(role.id)} className={cn('w-full rounded-xl border p-3 text-left transition', selected?.id === role.id ? 'border-primary/30 bg-primary/5' : 'border-border bg-white hover:bg-slate-50')}>
          <div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="h-4 w-4 shrink-0" /><span className="truncate">{role.name}</span></div>
          <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{role.description || '未填写说明'}</p>
          <p className="mt-2 text-xs text-muted-foreground">{role.permissionCount} 项权限 · {role.assignedMemberCount} 位成员{role.systemKey ? ' · 预置角色' : ''}</p>
        </button>)}
        {!roles.length && <p className="rounded-xl border border-dashed p-4 text-xs text-muted-foreground">还没有角色，请先创建。</p>}
      </aside>
      {selected ? <section className="min-w-0 rounded-xl border border-border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
          <div><h3 className="font-semibold">{selected.name}</h3><p className="mt-1 text-xs text-muted-foreground">{selected.description || '未填写说明'}</p></div>
          <div className="flex gap-2">
            {canManageRoles && <Button disabled={selected.systemKey === 'ADMIN'} title={selected.systemKey === 'ADMIN' ? '管理员角色固定不可修改' : undefined} onClick={() => setDraft({ id: selected.id, name: selected.name, description: selected.description ?? '' })}><Pencil className="mr-1 h-3.5 w-3.5" />编辑</Button>}
            {canManageRoles && <Button disabled={Boolean(selected.systemKey)} title={selected.systemKey ? '预置角色不能删除' : undefined} onClick={() => setDeleting(selected)}><Trash2 className="mr-1 h-3.5 w-3.5" />删除</Button>}
          </div>
        </div>
        <div className="space-y-4 p-4">
          <div role="group" aria-label="权限栏目" className="flex flex-wrap gap-2 rounded-xl bg-slate-50 p-2">
            {sections.map((name) => {
              const actions = catalog.filter((module) => module.section === name).flatMap((module) => module.actions);
              const count = actions.filter((action) => selected.permissionKeys.includes(action.key)).length;
              return <button key={name} type="button" aria-pressed={section === name} onClick={() => { setSection(name); setKeyword(''); }} className={cn('rounded-lg px-3 py-2 text-sm transition', section === name ? 'bg-white font-semibold text-primary shadow-sm' : 'text-muted-foreground hover:bg-white/70')}>
                {name}<span className="ml-2 text-[11px] font-normal tabular-nums">{count}/{actions.length}</span>
              </button>;
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="text-sm font-semibold">{section}</h4><p className="mt-1 text-xs text-muted-foreground">按功能模块维护操作权限。</p></div>
            <Field label="查找操作" aria-label="查找当前栏目权限" placeholder={`在${section}中搜索模块或操作`} value={keyword} onChange={(event) => setKeyword(event.target.value)} />
          </div>
          <p className="text-xs leading-5 text-muted-foreground">勾选具体操作会自动包含该模块的查看权限；取消查看会清除该模块的其他权限。多个角色的权限按并集合并。</p>
          {visibleModules.map((module) => <fieldset key={module.key} className="rounded-lg border border-border p-3">
            <legend className="px-1 text-xs font-semibold">{module.label}</legend>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{module.actions.map((action) => <label key={action.key} className="flex cursor-pointer items-start gap-2 text-xs">
              <input type="checkbox" aria-label={`${module.label}：${action.label}（${action.key}）`} className="mt-0.5 accent-primary" checked={selected.permissionKeys.includes(action.key)} disabled={!canGrantPermissions || selected.systemKey === 'ADMIN' || saveRole.isPending} onChange={(event) => void togglePermission(action.key, event.target.checked)} />
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5"><span>{action.label}</span><code className="break-all text-[10px] text-slate-400">{action.key}</code></span>
            </label>)}</div>
          </fieldset>)}
          {!visibleModules.length && <p className="text-sm text-muted-foreground">当前栏目没有匹配的模块或操作。</p>}
        </div>
      </section> : <div className="rounded-xl border border-dashed p-8 text-sm text-muted-foreground">创建角色后，在这里配置权限。</div>}
    </div>
    <Modal open={Boolean(draft)} onOpenChange={(open) => { if (!open) setDraft(null); }} title={draft?.id ? '编辑角色' : '创建角色'} submitLabel="确认" submitDisabled={Boolean(nameError) || saveRole.isPending} onSubmit={() => void submitRole()} size="compact">
      <div className="space-y-4"><Field label="角色名称" required maxLength={40} error={nameError} value={draft?.name ?? ''} onChange={(event) => setDraft((current) => current && { ...current, name: event.target.value })} /><Field label="角色说明" maxLength={200} value={draft?.description ?? ''} onChange={(event) => setDraft((current) => current && { ...current, description: event.target.value })} /></div>
    </Modal>
    <ConfirmModal open={Boolean(deleting)} onClose={() => setDeleting(null)} title="删除角色" description={`删除「${deleting?.name ?? ''}」？已分配给成员的角色不能删除，请先在成员管理解除分配。`} onConfirm={() => void confirmDelete()} />
  </div>;
}
