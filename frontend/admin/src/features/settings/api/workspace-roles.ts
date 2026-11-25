'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createWorkspaceRole,
  deleteWorkspaceRole,
  getWorkspacePermissionCatalog,
  listWorkspaceRoles,
  updateWorkspaceRole,
  type WorkspaceRoleRequest,
} from '@/shared/api';
import { useTenantStore } from '@/stores/tenant-store';

export type WorkspaceRole = {
  id: number;
  systemKey?: string | null;
  name: string;
  description?: string | null;
  permissionKeys: string[];
  permissionCount: number;
  assignedMemberCount: number;
};

function useWorkspaceScope() {
  return useTenantStore((state) => state.selectedTenantSlug) ?? 'default';
}

export function useWorkspaceRoles() {
  const scope = useWorkspaceScope();
  return useQuery({
    queryKey: ['workspace-roles', scope],
    queryFn: async ({ signal }): Promise<WorkspaceRole[]> => {
      const roles = await listWorkspaceRoles({ signal });
      return roles.flatMap((role) => {
        const { id, name, permissionKeys } = role;
        if (id == null || name == null || !permissionKeys) return [];
        return [{
          ...role,
          id,
          name,
          permissionKeys,
          permissionCount: role.permissionCount ?? permissionKeys.length,
          assignedMemberCount: role.assignedMemberCount ?? 0,
        }];
      });
    },
    staleTime: 30_000,
  });
}

export function useWorkspacePermissionCatalog() {
  const scope = useWorkspaceScope();
  return useQuery({
    queryKey: ['workspace-permission-catalog', scope],
    queryFn: async ({ signal }) => {
      const modules = await getWorkspacePermissionCatalog({ signal });
      return modules.flatMap(({ key, label, section, actions }) => {
        if (!key || !label || !section) return [];
        return [{
          key,
          label,
          section,
          actions: (actions ?? []).flatMap((action) =>
            action.key && action.label ? [{ key: action.key, label: action.label }] : [],
          ),
        }];
      });
    },
    staleTime: 5 * 60_000,
  });
}

export function useSaveWorkspaceRole() {
  const scope = useWorkspaceScope();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id?: number; data: WorkspaceRoleRequest }) =>
      id ? updateWorkspaceRole(id, data) : createWorkspaceRole(data),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workspace-roles', scope] }),
  });
}

export function useDeleteWorkspaceRole() {
  const scope = useWorkspaceScope();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => deleteWorkspaceRole(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workspace-roles', scope] }),
  });
}
