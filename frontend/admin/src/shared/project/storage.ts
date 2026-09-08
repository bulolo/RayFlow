const PROJECT_ID_PREFIX = 'rf_project_id';

export function getStoredProjectId(tenantSlug?: string | null): number | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(`${PROJECT_ID_PREFIX}:${tenantSlug || 'default'}`);
  const value = raw ? Number(raw) : NaN;
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function persistProjectId(tenantSlug: string | null | undefined, projectId: number | null) {
  if (typeof window === 'undefined') return;
  const key = `${PROJECT_ID_PREFIX}:${tenantSlug || 'default'}`;
  if (projectId == null) {
    window.localStorage.removeItem(key);
  } else {
    window.localStorage.setItem(key, String(projectId));
  }
}
