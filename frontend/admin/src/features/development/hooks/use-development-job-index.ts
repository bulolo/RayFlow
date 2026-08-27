'use client';

import { useQuery } from '@tanstack/react-query';
import { listFlinkJobSummaries, type FlinkJobSummaryResponse } from '@/shared/api';
import { collectAllPages } from '@/shared/api/pagination';
import { getStoredTenantSlug } from '@/shared/tenant/storage';

const INDEX_PAGE_SIZE = 200;

export function useDevelopmentJobIndex(enabled: boolean, keyword?: string) {
  const tenantSlug = getStoredTenantSlug();
  const normalizedKeyword = keyword?.trim() || undefined;
  return useQuery({
    queryKey: ['development-job-index', tenantSlug, normalizedKeyword],
    enabled,
    queryFn: (): Promise<FlinkJobSummaryResponse[]> => collectAllPages(
      (page, size) => listFlinkJobSummaries({ page, size, keyword: normalizedKeyword }),
      (job) => job.id,
      INDEX_PAGE_SIZE,
    ),
  });
}
