'use client';

import { useQuery } from '@tanstack/react-query';
import { collectAllPages, listFlinkRuntimes } from '@/shared/api';
import { useTenantStore } from '@/stores/tenant-store';

export function useWorkspaceFlinkRuntimes(enabled = true) {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);

  return useQuery({
    queryKey: ['workspace-flink-runtimes', tenantSlug],
    enabled,
    queryFn: ({ signal }) => collectAllPages(
      (page, size) => listFlinkRuntimes({ isPager: 1, page, size }, { signal }),
      (runtime) => runtime.id,
    ),
  });
}
