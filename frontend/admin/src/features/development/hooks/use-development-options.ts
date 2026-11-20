'use client';

import { useQuery } from '@tanstack/react-query';
import { listFlinkJarResources, listJobTemplates, listNotificationChannels, listServerConnections, listStarRocksConnections } from '@/shared/api';
import { collectAllPages } from '@/shared/api/pagination';
import { getStoredTenantSlug } from '@/shared/tenant/storage';

const OPTIONS_PAGE_SIZE = 200;

export function useDevelopmentNotificationChannels(enabled: boolean) {
  const tenantSlug = getStoredTenantSlug();
  return useQuery({
    queryKey: ['development-notification-channels', tenantSlug],
    enabled,
    queryFn: () => collectAllPages(
      (page, size) => listNotificationChannels({ isPager: 1, page, size }),
      (channel) => channel.id,
      OPTIONS_PAGE_SIZE,
    ),
  });
}

export function useDevelopmentJobTemplates(enabled: boolean, jobType = 'SQL') {
  return useQuery({
    queryKey: ['development-job-templates', jobType],
    enabled: enabled && (jobType === 'SQL' || jobType === 'STARROCKS_SQL' || jobType === 'SHELL' || jobType === 'FLINK_UDF'),
    queryFn: () => collectAllPages(
      (page, size) => listJobTemplates({ isPager: 1, page, size, activeOnly: true, jobType }),
      (template) => template.id,
      OPTIONS_PAGE_SIZE,
    ),
  });
}

export function useDevelopmentJarResources(enabled: boolean) {
  const tenantSlug = getStoredTenantSlug();
  return useQuery({
    queryKey: ['development-jar-resources', tenantSlug],
    enabled,
    queryFn: () => collectAllPages(
      (page, size) => listFlinkJarResources({ isPager: 1, page, size }),
      (resource) => resource.id,
      OPTIONS_PAGE_SIZE,
    ),
  });
}

export function useDevelopmentStarRocksConnections(enabled: boolean) {
  const tenantSlug = getStoredTenantSlug();
  return useQuery({
    queryKey: ['development-starrocks-connections', tenantSlug],
    enabled,
    queryFn: () => collectAllPages(
      (page, size) => listStarRocksConnections({ isPager: 1, page, size }),
      (connection) => connection.id,
      OPTIONS_PAGE_SIZE,
    ),
  });
}

export function useDevelopmentServerConnections(enabled: boolean) {
  const tenantSlug = getStoredTenantSlug();
  return useQuery({
    queryKey: ['development-server-connections', tenantSlug],
    enabled,
    queryFn: async () => (await listServerConnections()).list ?? [],
  });
}
