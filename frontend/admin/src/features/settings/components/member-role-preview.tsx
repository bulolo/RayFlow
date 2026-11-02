'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { Button, Modal } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import { apiClient } from '@/shared/api/client';
import { useWorkspaceRoles, type WorkspaceRole } from '../api/workspace-roles';
import { hasWorkspacePermission, useWorkspacePermissions } from '@/shared/auth/workspace-permissions';

type AssignedRole = { id: number; name: string; systemKey?: string | null };

export function MemberRolePreview({
  userId,
  username,
  workspaceRoles = [],
}: {
  userId: number;
  username: string;
  workspaceRoles?: AssignedRole[];
}) {
  const rolesQuery = useWorkspaceRoles();
  const permissions = useWorkspacePermissions();
  const canAssign = hasWorkspacePermission(permissions.data, 'permission:assign')
    && hasWorkspacePermission(permissions.data, 'member:update');
  const isWorkspaceAdmin = Boolean(permissions.data?.platformAdmin || permissions.data?.workspaceAdmin);
  const actorPermissionKeys = new Set(permissions.data?.permissionKeys ?? []);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const roles = rolesQuery.data ?? [];

  async function save() {
    setSaving(true);
    try {
      await apiClient(`/api/users/${userId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceRoleIds: selection }),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['listUsers'] }),
        queryClient.invalidateQueries({ queryKey: ['workspace-roles'] }),
      ]);
      setOpen(false);
      toast.success('成员角色已更新');
    } catch (error) {
      toast.error(getErrorMessage(error, '分配角色失败'));
    } finally {
      setSaving(false);
    }
  }

  return <>
    <div className="max-w-60 text-xs text-slate-600">{workspaceRoles.map((role) => role.name).join('、') || '未分配'}</div>
    {canAssign && <Button variant="ghost" className="mt-1 h-7 px-0 text-xs text-primary" disabled={rolesQuery.isLoading} onClick={() => {
      setSelection(workspaceRoles.map((role) => role.id));
      setOpen(true);
    }}>分配角色</Button>}
    <Modal open={open} onOpenChange={setOpen} title={`分配角色 · ${username}`} description="可为成员分配多个角色，权限按并集合并。" submitLabel="保存分配" size="narrow" submitDisabled={saving} onSubmit={() => void save()}>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span>角色权限来自当前工作空间的角色配置。</span><Link href="/config-center?tab=access&accessTab=roles" className="text-primary underline">管理角色</Link></div>
        <div className="max-h-72 space-y-2 overflow-auto">{roles.map((role: WorkspaceRole) => {
          const canAssignRole = isWorkspaceAdmin || (role.systemKey !== 'ADMIN'
            && role.permissionKeys.every((permission) => actorPermissionKeys.has(permission)));
          const checked = selection.includes(role.id);
          return <label key={role.id} className={`flex items-start gap-3 rounded-lg border border-border p-3 ${canAssignRole || checked ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}>
          <input type="checkbox" className="mt-1 accent-primary" checked={checked} disabled={!canAssignRole && !checked} title={!canAssignRole && !checked ? '不能分配超出自身权限范围的角色' : undefined} onChange={(event) => setSelection((current) => event.target.checked ? [...current, role.id] : current.filter((id) => id !== role.id))} />
          <span><span className="text-sm font-semibold">{role.name}</span><span className="mt-1 block text-xs text-muted-foreground">{role.description || '暂无说明'} · {role.permissionCount} 项权限</span></span>
        </label>;
        })}</div>
        {!roles.length && <p className="text-sm text-muted-foreground">当前工作空间没有角色。</p>}
        <p className="rounded-lg bg-slate-50 p-3 text-xs text-muted-foreground">已选 {selection.length} 个角色。清空选择会解除该成员的所有角色分配。</p>
      </div>
    </Modal>
  </>;
}
