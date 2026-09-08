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
