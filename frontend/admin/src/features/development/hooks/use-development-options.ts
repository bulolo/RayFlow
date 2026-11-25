'use client';

import { useQuery } from '@tanstack/react-query';
import { listFlinkJarResources, listJobTemplates, listNotificationChannels } from '@/shared/api';
import { collectAllPages } from '@/shared/api/pagination';
import { useTenantStore } from '@/stores/tenant-store';

export function useDevelopmentNotificationChannels(enabled: boolean) {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  return useQuery({
    queryKey: ['development-notification-channels', tenantSlug],
    enabled,
    queryFn: ({ signal }) => collectAllPages(
      (page, size) => listNotificationChannels({ isPager: 1, page, size }, { signal }),
      (channel) => channel.id,
    ),
  });
}

export function useDevelopmentJobTemplates(enabled: boolean, jobType = 'SQL') {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  return useQuery({
    queryKey: ['development-job-templates', tenantSlug, jobType],
    enabled: enabled && (jobType === 'SQL' || jobType === 'STARROCKS_SQL' || jobType === 'SHELL' || jobType === 'FLINK_UDF'),
    queryFn: ({ signal }) => collectAllPages(
      (page, size) => listJobTemplates({ isPager: 1, page, size, activeOnly: true, jobType }, { signal }),
      (template) => template.id,
    ),
  });
}

export function useDevelopmentJarResources(enabled: boolean) {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  return useQuery({
    queryKey: ['development-jar-resources', tenantSlug],
    enabled,
    queryFn: ({ signal }) => collectAllPages(
      (page, size) => listFlinkJarResources({ isPager: 1, page, size }, { signal }),
      (resource) => resource.id,
    ),
  });
}
