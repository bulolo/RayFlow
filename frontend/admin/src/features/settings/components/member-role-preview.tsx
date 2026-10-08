'use client';

import { useState } from 'react';
import Link from 'next/link';
import { toast } from '@/lib/toast';
import { Button, Modal } from '@/components/ui';
import { usePermissionPlan } from '../hooks/use-permission-plan';
import { effectiveGrants } from '../lib/permission-model';

export function MemberRolePreview({ userId, username }: { userId: number; username: string }) {
  const store = usePermissionPlan();
  return <RolePicker key={`${store.scopeKey}:${userId}`} userId={userId} username={username} store={store} />;
}

function RolePicker({ userId, username, store }: { userId: number; username: string; store: ReturnType<typeof usePermissionPlan> }) {
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<string[]>([]);
  const assigned = store.plan.assignments[String(userId)] ?? [];
  const roleNames = store.plan.roles.filter((role) => assigned.includes(role.id)).map((role) => role.name);
  const preview = { ...store.plan, assignments: { ...store.plan.assignments, [userId]: selection } };
  return <>
    <div className="max-w-60 text-xs text-slate-600">{roleNames.join('、') || '未分配'}</div>
    <Button variant="ghost" className="mt-1 h-7 px-0 text-xs text-primary" onClick={() => { setSelection(assigned); setOpen(true); }}>分配角色</Button>
    <Modal open={open} onOpenChange={setOpen} title={`分配角色 · ${username}`} description="仅预览成员分配角色的界面效果，不修改账号身份或真实权限，刷新后重置。" submitLabel="确认演示" size="narrow" onSubmit={() => {
      if (store.update((current) => ({ ...current, assignments: { ...current.assignments, [userId]: selection.filter((id) => current.roles.some((role) => role.id === id)) } }))) {
        setOpen(false);
        toast.success('已更新演示角色分配，真实权限未改变');
      }
    }}>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>可选择多个角色，权限按并集合并</span><Link href="/config-center?tab=access&accessTab=roles" className="text-primary underline">创建与配置角色</Link></div>
        <div className="max-h-72 space-y-2 overflow-auto">{store.plan.roles.map((role) => <label key={role.id} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3">
          <input type="checkbox" className="mt-1 accent-primary" checked={selection.includes(role.id)} onChange={(event) => setSelection((current) => event.target.checked ? [...current, role.id] : current.filter((id) => id !== role.id))} />
          <span><span className="text-sm font-semibold">{role.name}</span><span className="mt-1 block text-xs text-muted-foreground">{role.description || '暂无描述'} · {role.grants.length} 项权限</span></span>
        </label>)}</div>
        {!store.plan.roles.length && <p className="text-sm text-muted-foreground">请先在角色与权限页面创建角色。</p>}
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-muted-foreground">已选 {selection.filter((id) => store.plan.roles.some((role) => role.id === id)).length} 个角色，合并后 {effectiveGrants(preview, String(userId)).length} 项权限。不选择角色表示清除演示分配，不影响当前成员身份。</p>
      </div>
    </Modal>
  </>;
}
