'use client';

import { useQuery } from '@tanstack/react-query';
import { collectAllPages, listServerConnections, listStarRocksConnections, useListDataSources } from '@/shared/api';
import { hasWorkspacePermission, useWorkspacePermissions } from '@/shared/auth/workspace-permissions';
import { useTenantStore } from '@/stores/tenant-store';

export function useWorkspaceDataSources(enabled = true) {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const permissions = useWorkspacePermissions();
  const canReadNative = hasWorkspacePermission(permissions.data, 'data-source:read');
  const canReadStarRocks = hasWorkspacePermission(permissions.data, 'starrocks:read');
  const canRead = canReadNative || canReadStarRocks;
  const query = useListDataSources({
    query: { queryKey: ['data-sources', tenantSlug, canReadNative, canReadStarRocks], enabled: enabled && canRead, retry: false },
  });
  return { ...query, data: canRead ? query.data : undefined, canRead };
}

export function useWorkspaceServerConnections(enabled = true) {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  return useQuery({
    queryKey: ['workspace-server-connections', tenantSlug],
    enabled,
    queryFn: async ({ signal }) => (await listServerConnections({ signal })).list ?? [],
  });
}

export function useWorkspaceStarRocksConnections(enabled = true) {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  return useQuery({
    queryKey: ['workspace-starrocks-connections', tenantSlug],
    enabled,
    queryFn: ({ signal }) => collectAllPages(
      (page, size) => listStarRocksConnections({ isPager: 1, page, size }, { signal }),
      (connection) => connection.id,
    ),
  });
}
