import { create } from 'zustand';
import { getStoredProjectId, persistProjectId } from '@/shared/project/storage';
import type { ProjectResponse } from '@/shared/api';

export interface ProjectOption {
  id: number;
  projectName: string;
  projectKey: string;
  description?: string;
  status: string;
  isDefault: boolean;
}

export function normalizeProjectOptions(projects?: ProjectResponse[]): ProjectOption[] {
  return (projects ?? []).flatMap((project) => project.id == null ? [] : [{
    id: project.id,
    projectName: project.projectName || `项目 #${project.id}`,
    projectKey: project.projectKey || String(project.id),
    description: project.description,
    status: project.status || 'ACTIVE',
    isDefault: Boolean(project.isDefault),
  }]);
}

interface ProjectState {
  selectedProjectId: number | null;
  projectOptions: ProjectOption[];
  setProjectOptions: (tenantSlug: string | null, projects: ProjectOption[]) => void;
  setSelectedProject: (tenantSlug: string | null, projectId: number) => void;
}

export const useProjectStore = create<ProjectState>((set) => ({
  selectedProjectId: null,
  projectOptions: [],
  setProjectOptions: (tenantSlug, projects) => set(() => {
    const storedId = getStoredProjectId(tenantSlug);
    const selected = projects.find((project) => project.id === storedId && project.status === 'ACTIVE')
      ?? projects.find((project) => project.isDefault)
      ?? projects.find((project) => project.status === 'ACTIVE')
      ?? projects[0]
      ?? null;
    persistProjectId(tenantSlug, selected?.id ?? null);
    return { projectOptions: projects, selectedProjectId: selected?.id ?? null };
  }),
  setSelectedProject: (tenantSlug, projectId) => {
    persistProjectId(tenantSlug, projectId);
    set({ selectedProjectId: projectId });
  },
}));
