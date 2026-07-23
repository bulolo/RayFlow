export const TENANT_SLUG_KEY = 'rf_tenant_slug';
export const TENANT_NAME_KEY = 'rf_tenant_name';

export interface TenantSelection {
  tenantName?: string;
  tenantSlug?: string;
}

export function getStoredTenantSlug() {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TENANT_SLUG_KEY);
}

export function getStoredTenantName() {
  if (typeof window === 'undefined') return '默认';
  return window.localStorage.getItem(TENANT_NAME_KEY) ?? '默认';
}

export function persistTenantSelection(tenant: TenantSelection | null) {
  if (typeof window === 'undefined') return;
  if (!tenant) {
    window.localStorage.removeItem(TENANT_SLUG_KEY);
    window.localStorage.removeItem(TENANT_NAME_KEY);
    return;
  }
  window.localStorage.setItem(TENANT_SLUG_KEY, tenant.tenantSlug ?? 'default');
  window.localStorage.setItem(TENANT_NAME_KEY, tenant.tenantName ?? '默认');
}
