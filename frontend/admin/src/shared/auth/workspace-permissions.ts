'use client';

import { useQuery } from '@tanstack/react-query';
import { current as getCurrentWorkspacePermissions, TENANT_HEADER } from '@/shared/api';
import { useTenantStore } from '@/stores/tenant-store';

type WorkspacePermissions = {
  platformAdmin: boolean;
  workspaceAdmin: boolean;
  permissionKeys: string[];
};

export const WORKSPACE_JOB_MODULES = ['flink-job', 'shell-job', 'db-sql-job'];

export function useWorkspacePermissions() {
  const scope = useTenantStore((state) => state.selectedTenantSlug);
  const selectionHydrated = useTenantStore((state) => state.selectionHydrated);
  return useQuery({
    queryKey: ['workspace-permissions', scope],
    enabled: selectionHydrated,
    queryFn: async ({ signal }): Promise<WorkspacePermissions> => {
      const permissions = await getCurrentWorkspacePermissions({ signal, headers: { [TENANT_HEADER]: scope ?? '' } });
      return {
        platformAdmin: permissions.platformAdmin === true,
        workspaceAdmin: permissions.workspaceAdmin === true,
        permissionKeys: permissions.permissionKeys ?? [],
      };
    },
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
