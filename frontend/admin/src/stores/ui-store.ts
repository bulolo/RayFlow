import { create } from 'zustand';
import {
  getCurrentUser,
  getToken,
  setSession as saveSessionToStorage,
  clearSession as clearSessionFromStorage,
  type AuthUser,
} from '@/lib/auth';
import type { TenantResponse } from '@/lib/sdk';

const TENANT_SLUG_KEY = 'rf_tenant_slug';
const TENANT_NAME_KEY = 'rf_tenant_name';

function getStoredTenantSlug() {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TENANT_SLUG_KEY);
}

function getStoredTenantName() {
  if (typeof window === 'undefined') return '默认组织';
  return window.localStorage.getItem(TENANT_NAME_KEY) ?? '默认组织';
}

function persistTenant(tenant: TenantResponse | null) {
  if (typeof window === 'undefined') return;
  if (!tenant) {
    window.localStorage.removeItem(TENANT_SLUG_KEY);
    window.localStorage.removeItem(TENANT_NAME_KEY);
    return;
  }
  window.localStorage.setItem(TENANT_SLUG_KEY, tenant.tenantSlug ?? 'default');
  window.localStorage.setItem(TENANT_NAME_KEY, tenant.tenantName ?? '默认组织');
}

interface UIState {
  settingsOpen: boolean;
  platformOpen: boolean;
  selectedOrg: string;
  selectedTenantSlug: string | null;
  tenantOptions: TenantResponse[];
  sessionHydrated: boolean;
  token: string | null;
  user: AuthUser | null;
  setSettingsOpen: (open: boolean) => void;
  setPlatformOpen: (open: boolean) => void;
  setSelectedTenant: (tenant: TenantResponse) => void;
  setTenantOptions: (tenants: TenantResponse[]) => void;
  hydrateSession: () => void;
  setSession: (token: string, user?: AuthUser) => void;
  clearSession: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  settingsOpen: false,
  platformOpen: false,
  selectedOrg: '默认组织',
  selectedTenantSlug: null,
  tenantOptions: [],
  sessionHydrated: false,
  token: null,
  user: null,
  setSettingsOpen: (open) => set({ settingsOpen: open }),
  setPlatformOpen: (open) => set({ platformOpen: open }),
  setSelectedTenant: (tenant) => {
    persistTenant(tenant);
    set({ selectedOrg: tenant.tenantName, selectedTenantSlug: tenant.tenantSlug });
  },
  setTenantOptions: (tenants) => set((state) => {
    const storedSlug = state.selectedTenantSlug ?? getStoredTenantSlug();
    const matched = tenants.find((tenant) => tenant.tenantSlug === storedSlug) ?? tenants[0] ?? null;
    persistTenant(matched);
    return {
      tenantOptions: tenants,
      selectedOrg: matched?.tenantName ?? '默认组织',
      selectedTenantSlug: matched?.tenantSlug ?? null,
    };
  }),
  hydrateSession: () => set({
    sessionHydrated: true,
    token: getToken(),
    user: getCurrentUser(),
    selectedTenantSlug: getStoredTenantSlug(),
    selectedOrg: getStoredTenantName(),
  }),
  setSession: (token, user) => {
    saveSessionToStorage(token, user);
    set({ sessionHydrated: true, token, user: user ?? null });
  },
  clearSession: () => {
    clearSessionFromStorage();
    persistTenant(null);
    set({
      sessionHydrated: true,
      token: null,
      user: null,
      selectedOrg: '默认组织',
      selectedTenantSlug: null,
      tenantOptions: [],
      platformOpen: false,
      settingsOpen: false,
    });
  },
}));
