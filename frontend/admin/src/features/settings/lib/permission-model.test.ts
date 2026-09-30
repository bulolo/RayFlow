import { describe, expect, it } from 'vitest';
import { PERMISSION_CATALOG, changePermission } from './permission-catalog';
import { createPermissionPlan, effectiveGrants, removeRole, roleNameError } from './permission-model';

describe('permission interface prototype', () => {
  it('uses unique current capability IDs with a read option in each module', () => {
    const keys = PERMISSION_CATALOG.flatMap((group) => group.actions.map((action) => action.key));
    expect(new Set(keys).size).toBe(keys.length);
    for (const group of PERMISSION_CATALOG) expect(keys).toContain(`${group.key}:read`);
    expect(keys).toContain('shell-job:run');
    expect(keys).toContain('scheduler:schedule');
    expect(keys.some((key) => key.startsWith('project:'))).toBe(false);
  });
  it('keeps preview read and action checkboxes consistent', () => {
    const grants = changePermission([], 'shell-job:run', true);
    expect(grants).toEqual(expect.arrayContaining(['shell-job:read', 'shell-job:run']));
    expect(changePermission(grants, 'shell-job:read', false)).toEqual([]);
  });
  it('validates names and combines assigned role previews without duplicates', () => {
    const plan = createPermissionPlan();
    expect(roleNameError(plan.roles, ' 只读观察员 ')).toBeTruthy();
    expect(roleNameError(plan.roles, '开发者')).toBe('');
    plan.assignments['7'] = ['viewer', 'viewer'];
    expect(effectiveGrants(plan, '7')).toEqual(plan.roles[0].grants);
    expect(() => removeRole(plan, 'viewer')).toThrow('角色仍分配给用户');
    expect(createPermissionPlan().assignments).toEqual({});
  });
});

it('keeps only three independent demo roles with valid read prerequisites', () => {
  const plan = createPermissionPlan();
  expect(plan.roles.map(role => role.name)).toEqual(['只读观察员', '管理员', '开发运维']);
  const keys = new Set(PERMISSION_CATALOG.flatMap(group => group.actions.map(action => action.key)));
  for (const role of plan.roles) {
    expect(new Set(role.grants).size).toBe(role.grants.length);
    for (const key of role.grants) {
      expect(keys.has(key)).toBe(true);
      expect(role.grants).toContain(`${key.split(':')[0]}:read`);
    }
  }
  expect(plan.roles[0].grants.every(key => key.endsWith(':read'))).toBe(true);
  expect(new Set(plan.roles[1].grants)).toEqual(keys);
  expect(plan.roles[2].grants).not.toContain('permission:grant');
  expect(plan.roles[2].grants).toContain('flink-runtime:session');
  plan.roles[0].grants.push('fake');
  expect(createPermissionPlan().roles[0].grants).not.toContain('fake');
});

it('matches current navigation and excludes unsupported or duplicate operations', () => {
  expect(new Set(PERMISSION_CATALOG.map(group => group.section))).toEqual(new Set(['总览', '开发运维', '任务调度', '资源中心', '配置中心']));
  const keys = PERMISSION_CATALOG.flatMap(group => group.actions.map(action => action.key));
  expect(keys).toEqual(expect.arrayContaining(['scheduler:copy', 'scheduler:transfer', 'scheduler:rollback', 'flink-runtime:gateway', 'fluss:topic', 'starrocks:transfer', 'debezium:deploy', 'debezium:transfer']));
  expect(keys).not.toContain('object-storage:upload');
  expect(keys).not.toContain('object-storage:delete');
  expect(keys).not.toContain('jar-resource:create');
  expect(keys).not.toContain('paimon:execute');
  expect(keys).toContain('paimon:delete-data');
  expect(keys).not.toContain('kafka:consumer');
  expect(PERMISSION_CATALOG.find(group => group.key === 'variable')?.section).toBe('开发运维');
});
