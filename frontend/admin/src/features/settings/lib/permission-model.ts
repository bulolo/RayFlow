import { PERMISSION_CATALOG, changePermission } from './permission-catalog';

export type LocalRole = { id: string; name: string; description: string; grants: string[] };
export type PermissionPlan = { roles: LocalRole[]; assignments: Record<string, string[]> };

export function createPermissionPlan(): PermissionPlan {
  const reads = PERMISSION_CATALOG.map((group) => `${group.key}:read`);
  const grants = (...keys: string[]) => keys.reduce((result, key) => changePermission(result, key, true), [] as string[]);
  const modules = (...keys: string[]) => PERMISSION_CATALOG.filter((group) => keys.includes(group.key)).flatMap((group) => group.actions.map((action) => action.key));
  return {
    roles: [
      { id: 'viewer', name: '只读观察员', description: '查看工作空间资源和执行记录，不包含变更操作。', grants: reads },
      {
        id: 'workspace-admin', name: '管理员',
        description: '管理当前工作空间的作业、资源、成员与角色配置，不包含平台管理。',
        grants: PERMISSION_CATALOG.flatMap((group) => group.actions.map((action) => action.key)),
      },
      {
        id: 'developer', name: '开发运维',
        description: '开发、发布和运行作业，管理工作流调度，操作 Session 与 Gateway，查询数据并维护环境变量。',
        grants: grants('overview:read', ...modules('flink-job', 'shell-job', 'scheduler', 'variable'),
          'flink-runtime:session', 'flink-runtime:gateway', 'jar-resource:read', 'server:read', 'paimon:query', 'starrocks:query',
          'kafka:read', 'fluss:read', 'debezium:read', 'object-storage:read', 'alert:read'),
      },
    ],
    assignments: {},
  };
}

export function roleNameError(roles: LocalRole[], name: string, id?: string) {
  if (!name.trim()) return '请输入角色名称';
  if (name.trim().length > 40) return '角色名称不能超过 40 个字符';
  if (roles.some((role) => role.id !== id && role.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())) return '角色名称已存在';
  return '';
}

export function effectiveGrants(plan: PermissionPlan, userId: string): string[] {
  const assigned = new Set(plan.assignments[userId] ?? []);
  return [...new Set(plan.roles.filter((role) => assigned.has(role.id)).flatMap((role) => role.grants))];
}

export function removeRole(plan: PermissionPlan, id: string): PermissionPlan {
  if (Object.values(plan.assignments).some((roles) => roles.includes(id))) throw new Error('角色仍分配给用户，请先解除分配');
  return { ...plan, roles: plan.roles.filter((role) => role.id !== id) };
}
