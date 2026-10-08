import { describe, expect, it } from 'vitest';
import { changePermission, roleNameError } from './permission-model';

describe('workspace role permissions', () => {
  it('adds the module read permission when an action is granted', () => {
    expect(changePermission([], 'shell-job:run', true)).toEqual(['shell-job:run', 'shell-job:read']);
  });

  it('removes all module actions when read access is removed', () => {
    expect(changePermission(['shell-job:read', 'shell-job:run', 'scheduler:read'], 'shell-job:read', false))
      .toEqual(['scheduler:read']);
  });

  it('validates role names without treating the current role as a duplicate', () => {
    const roles = [{ id: 1, name: '管理员' }, { id: 2, name: '开发运维' }];
    expect(roleNameError(roles, ' 管理员 ')).toBe('角色名称已存在');
    expect(roleNameError(roles, '管理员', 1)).toBe('');
    expect(roleNameError(roles, '  ')).toBe('请输入角色名称');
  });
});
