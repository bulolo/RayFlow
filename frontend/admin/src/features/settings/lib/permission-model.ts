import { PERMISSION_CATALOG } from './permission-catalog';

export type LocalRole = { id: string; name: string; description: string; grants: string[] };
export type PermissionPlan = { roles: LocalRole[]; assignments: Record<string, string[]> };

export function createPermissionPlan(): PermissionPlan {
  const reads = PERMISSION_CATALOG.map((group) => `${group.key}:read`);
  return { roles: [{ id: 'viewer', name: '只读观察员', description: '查看工作空间资源和执行记录，不包含变更操作。', grants: reads }], assignments: {} };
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
