'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import { FolderKanban, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useCreateProject, useListProjects } from '@/shared/api';
import { useTenantStore } from '@/stores/tenant-store';
import { normalizeProjectOptions } from '@/stores/project-store';
import { getErrorMessage } from '@/lib/error-message';

export default function ProjectsPage() {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const queryClient = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const projects = useListProjects({
    query: { queryKey: ['projects', tenantSlug], enabled: Boolean(tenantSlug) },
  });
  const createProject = useCreateProject({ mutation: {
    onSuccess: async () => {
      setCreating(false);
      setName('');
      setKey('');
      await queryClient.invalidateQueries({ queryKey: ['projects', tenantSlug] });
      toast.success('项目已创建');
    },
    onError: (error) => toast.error(getErrorMessage(error, '创建项目失败')),
  } });
  const projectRows = normalizeProjectOptions(projects.data);

  return (
    <main className="px-6 py-6 lg:px-8">
      <div className="mb-6 flex items-start justify-between border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <FolderKanban className="h-5 w-5 text-primary" />
            <h1 className="text-2xl font-bold">项目</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">项目隔离开发、运维和任务调度；资源中心仍由当前工作空间共享。</p>
        </div>
        <button className="flex h-9 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-bold text-white" onClick={() => setCreating(true)}>
          <Plus className="h-4 w-4" />新建项目
        </button>
      </div>

      {creating ? (
        <form className="mb-5 grid gap-3 rounded-xl border border-border bg-white p-4 md:grid-cols-[1fr_1fr_auto]" onSubmit={(event) => {
          event.preventDefault();
          createProject.mutate({ data: { projectName: name.trim(), projectKey: key.trim(), description: '' } });
        }}>
          <input className="h-10 rounded-lg border border-border px-3 text-sm" placeholder="项目名称" value={name} onChange={(event) => setName(event.target.value)} required />
          <input className="h-10 rounded-lg border border-border px-3 text-sm" placeholder="项目标识，如 crm-data" value={key} onChange={(event) => setKey(event.target.value.toLowerCase())} pattern="[a-z0-9][a-z0-9-]{1,62}" required />
          <div className="flex gap-2">
            <button className="rounded-lg bg-primary px-4 text-sm font-bold text-white" disabled={createProject.isPending}>保存</button>
            <button type="button" className="rounded-lg border border-border px-4 text-sm font-bold" onClick={() => setCreating(false)}>取消</button>
          </div>
        </form>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {projectRows.map((project) => (
          <Link key={project.id} href={`/projects/${project.id}/development`} className="rounded-xl border border-border bg-white p-5 shadow-sm transition hover:border-primary/30 hover:shadow-md">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-slate-900">{project.projectName}</h2>
              <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-500">{project.isDefault ? '默认' : project.status === 'ACTIVE' ? '启用' : '已归档'}</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">{project.description || project.projectKey}</p>
          </Link>
        ))}
      </div>
    </main>
  );
}
