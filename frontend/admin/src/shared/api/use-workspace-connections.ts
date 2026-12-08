'use client';

import { useQuery } from '@tanstack/react-query';
import { collectAllPages, listServerConnections, listStarRocksConnections, useListDataSources } from '@/shared/api';
import { useTenantStore } from '@/stores/tenant-store';

export function useWorkspaceDataSources(enabled = true) {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  return useListDataSources({ query: { queryKey: ['data-sources', tenantSlug], enabled, retry: false } });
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
