export type RoleNameCandidate = { id: number; name: string };

export function changePermission(permissionKeys: string[], key: string, checked: boolean): string[] {
  const moduleKey = key.slice(0, key.indexOf(':'));
  const next = new Set(permissionKeys);
  if (checked) {
    next.add(key);
    next.add(`${moduleKey}:read`);
  } else if (key.endsWith(':read')) {
    for (const permission of next) {
      if (permission.startsWith(`${moduleKey}:`)) next.delete(permission);
    }
  } else {
    next.delete(key);
  }
  return [...next];
}

export function roleNameError(roles: RoleNameCandidate[], name: string, id?: number): string {
  const normalizedName = name.trim();
  if (!normalizedName) return '请输入角色名称';
  if (normalizedName.length > 40) return '角色名称不能超过 40 个字符';
  if (roles.some((role) => role.id !== id && role.name.trim().toLocaleLowerCase() === normalizedName.toLocaleLowerCase())) {
    return '角色名称已存在';
  }
  return '';
}
