// @vitest-environment jsdom
'use client';

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Permissions } from './permissions';

const fixture = vi.hoisted(() => ({
  roles: [
    { id: 1, systemKey: 'ADMIN', name: '管理员', description: '', permissionKeys: ['shell-job:read', 'shell-job:run'], permissionCount: 2, assignedMemberCount: 1 },
    { id: 2, systemKey: 'READ_ONLY', name: '只读', description: '', permissionKeys: ['shell-job:read'], permissionCount: 1, assignedMemberCount: 0 },
  ],
  catalog: [
    { key: 'shell-job', label: 'Shell 作业', section: '开发运维', actions: [{ key: 'shell-job:read', label: '查看' }, { key: 'shell-job:run', label: '运行与调试' }] },
    { key: 'flink-runtime', label: 'Flink 运行时', section: '资源中心', actions: [{ key: 'flink-runtime:read', label: '查看运行时与日志' }] },
    { key: 'jar-resource', label: 'Flink JAR 资源', section: '资源中心', actions: [{ key: 'jar-resource:read', label: '查看 JAR 资源' }] },
    { key: 'starrocks', label: 'StarRocks', section: '资源中心', actions: [{ key: 'starrocks:read', label: '查看连接与资源' }] },
    { key: 'scheduler', label: '工作流', section: '任务调度', actions: [{ key: 'scheduler:read', label: '查看' }, { key: 'scheduler:transfer', label: '导入与导出工作流' }] },
  ],
  save: vi.fn(async ({ id, data }: { id?: number; data: { name: string; description: string; permissionKeys: string[] } }) => ({
    id: id ?? 3,
    ...data,
    permissionCount: data.permissionKeys.length,
    assignedMemberCount: 0,
  })),
  remove: vi.fn(async () => undefined),
}));

vi.mock('../api/workspace-roles', () => ({
  useWorkspaceRoles: () => ({ data: fixture.roles, isLoading: false, isError: false }),
  useWorkspacePermissionCatalog: () => ({ data: fixture.catalog, isLoading: false, isError: false }),
  useSaveWorkspaceRole: () => ({ mutateAsync: fixture.save, isPending: false }),
  useDeleteWorkspaceRole: () => ({ mutateAsync: fixture.remove }),
}));

vi.mock('@/shared/auth/workspace-permissions', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/shared/auth/workspace-permissions')>(),
  useWorkspacePermissions: () => ({
    data: { platformAdmin: false, workspaceAdmin: true, permissionKeys: [] },
  }),
}));

let root: Root;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<Permissions />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function column(name: string) {
  const button = [...document.querySelectorAll<HTMLButtonElement>('[aria-label="权限栏目"] button')]
    .find((item) => item.textContent?.startsWith(name))!;
  await act(async () => button.click());
}

it('groups permission modules by navigation section', async () => {
  await column('资源中心');
  const legends = [...document.querySelectorAll('legend')].map((item) => item.textContent);
  expect(legends).toContain('StarRocks');
  expect(legends).toContain('Flink JAR 资源');
  expect(legends).not.toContain('Shell 作业');
  await column('任务调度');
  expect([...document.querySelectorAll('legend')].map((item) => item.textContent)).toEqual(['工作流']);
});

it('loads persisted workspace roles and reflects each role grants', async () => {
  expect(document.querySelector('[aria-label="选择角色 管理员"]')).not.toBeNull();
  expect(document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：运行与调试（shell-job:run）"]')?.checked).toBe(true);
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="选择角色 只读"]')!.click());
  expect(document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：查看（shell-job:read）"]')?.checked).toBe(true);
  expect(document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：运行与调试（shell-job:run）"]')?.checked).toBe(false);
});
