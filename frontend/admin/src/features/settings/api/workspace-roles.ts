'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/shared/api/client';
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

export type WorkspacePermissionModule = {
  key: string;
  label: string;
  section: string;
  actions: { key: string; label: string }[];
};

export type WorkspaceRoleRequest = {
  name: string;
  description: string;
  permissionKeys: string[];
};

function useWorkspaceScope() {
  return useTenantStore((state) => state.selectedTenantSlug) ?? 'default';
}

export function useWorkspaceRoles() {
  const scope = useWorkspaceScope();
  return useQuery({
    queryKey: ['workspace-roles', scope],
    queryFn: () => apiClient<WorkspaceRole[]>('/api/workspace/roles'),
    staleTime: 30_000,
  });
}

export function useWorkspacePermissionCatalog() {
  const scope = useWorkspaceScope();
  return useQuery({
    queryKey: ['workspace-permission-catalog', scope],
    queryFn: () => apiClient<WorkspacePermissionModule[]>('/api/workspace/roles/permission-catalog'),
    staleTime: 5 * 60_000,
  });
}

export function useSaveWorkspaceRole() {
  const scope = useWorkspaceScope();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id?: number; data: WorkspaceRoleRequest }) =>
      apiClient<WorkspaceRole>(id ? `/api/workspace/roles/${id}` : '/api/workspace/roles', {
        method: id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workspace-roles', scope] }),
  });
}

export function useDeleteWorkspaceRole() {
  const scope = useWorkspaceScope();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => apiClient<void>(`/api/workspace/roles/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['workspace-roles', scope] }),
  });
}
