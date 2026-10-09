'use client';

import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
import { useTenantStore } from '@/stores/tenant-store';

export type WorkspacePermissions = {
  platformAdmin: boolean;
  workspaceAdmin: boolean;
  permissionKeys: string[];
};

export function useWorkspacePermissions() {
  const scope = useTenantStore((state) => state.selectedTenantSlug) ?? 'default';
  return useQuery({
    queryKey: ['workspace-permissions', scope],
    queryFn: () => apiClient<WorkspacePermissions>('/api/workspace/permissions/current'),
    staleTime: 30_000,
  });
}

export function canAccessWorkspaceModule(
  permissions: WorkspacePermissions | undefined,
  module: string,
): boolean {
  if (!permissions) return false;
  if (permissions.platformAdmin || permissions.workspaceAdmin) return true;
  return permissions.permissionKeys.some((key) => key.startsWith(`${module}:`));
}

export function canAccessAnyWorkspaceModule(
  permissions: WorkspacePermissions | undefined,
  modules: string[],
): boolean {
  return modules.some((module) => canAccessWorkspaceModule(permissions, module));
}

export function hasWorkspacePermission(
  permissions: WorkspacePermissions | undefined,
  permissionKey: string,
): boolean {
  return Boolean(permissions && (permissions.platformAdmin || permissions.workspaceAdmin
    || permissions.permissionKeys.includes(permissionKey)));
}
