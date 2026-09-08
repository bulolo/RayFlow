'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { FolderKanban } from 'lucide-react';
import { useListProjects } from '@/shared/api';
import { normalizeProjectOptions, useProjectStore } from '@/stores/project-store';
import { useTenantStore } from '@/stores/tenant-store';

export function ProjectSwitcher() {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const { projectOptions, selectedProjectId, setProjectOptions, setSelectedProject } = useProjectStore();
  const projects = useListProjects({
    query: { queryKey: ['projects', tenantSlug], enabled: Boolean(tenantSlug) },
  });

  useEffect(() => {
    if (projects.data) setProjectOptions(tenantSlug, normalizeProjectOptions(projects.data));
  }, [projects.data, setProjectOptions, tenantSlug]);

  if (!tenantSlug || projects.isLoading || projectOptions.length === 0) return null;

  return (
    <label className="hidden h-9 items-center gap-2 rounded-lg border border-border-subtle bg-white px-2.5 text-xs font-bold text-slate-700 shadow-sm md:flex">
      <FolderKanban className="h-3.5 w-3.5 text-primary" />
      <span className="sr-only">当前项目</span>
      <select
        aria-label="当前项目"
        className="max-w-32 bg-transparent outline-none"
        value={selectedProjectId ?? ''}
        onChange={async (event) => {
          const projectId = Number(event.target.value);
          await queryClient.cancelQueries();
          setSelectedProject(tenantSlug, projectId);
          queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'projects' });
          const nextPath = pathname.replace(/^\/projects\/\d+/, `/projects/${projectId}`);
          if (nextPath !== pathname) router.push(nextPath);
          await queryClient.invalidateQueries({ type: 'active' });
        }}
      >
        {projectOptions.map((project) => (
          <option key={project.id} value={project.id} disabled={project.status !== 'ACTIVE'}>
            {project.projectName}{project.status === 'ARCHIVED' ? '（已归档）' : ''}
          </option>
        ))}
      </select>
    </label>
  );
}
