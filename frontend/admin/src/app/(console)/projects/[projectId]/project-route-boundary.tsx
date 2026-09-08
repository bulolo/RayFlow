'use client';

import { useEffect, type ReactNode } from 'react';
import { useProjectStore } from '@/stores/project-store';
import { useTenantStore } from '@/stores/tenant-store';

export function ProjectRouteBoundary({ projectId, children }: { projectId: number; children: ReactNode }) {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const setSelectedProject = useProjectStore((state) => state.setSelectedProject);
  const selectedProjectId = useProjectStore((state) => state.selectedProjectId);

  useEffect(() => {
    if (!tenantSlug) return;
    setSelectedProject(tenantSlug, projectId);
  }, [projectId, setSelectedProject, tenantSlug]);

  return selectedProjectId === projectId
    ? children
    : <div className="h-80 animate-pulse bg-white" aria-label="项目加载中" />;
}
