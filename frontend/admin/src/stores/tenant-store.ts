import { create } from 'zustand';
import {
  getStoredTenantName,
  getStoredTenantSlug,
  persistTenantSelection,
  type TenantSelection,
} from '@/shared/tenant/storage';

interface WorkspaceOption extends TenantSelection {
  id?: number;
  locked?: boolean;
}

interface TenantState {
  selectedOrg: string;
  selectedTenantSlug: string | null;
  selectionHydrated: boolean;
  tenantOptions: WorkspaceOption[];
  hydrateTenantSelection: () => void;
  setSelectedTenant: (tenant: WorkspaceOption) => void;
  setTenantOptions: (tenants: WorkspaceOption[]) => void;
  clearTenantSelection: () => void;
}

export const useTenantStore = create<TenantState>((set) => ({
  selectedOrg: '默认',
  selectedTenantSlug: null,
  selectionHydrated: false,
  tenantOptions: [],
  hydrateTenantSelection: () => set((state) => state.selectionHydrated ? state : {
    selectedTenantSlug: getStoredTenantSlug(),
    selectedOrg: getStoredTenantName(),
    selectionHydrated: true,
  }),
  setSelectedTenant: (tenant) => {
    persistTenantSelection(tenant);
    set({ selectedOrg: tenant.tenantName ?? '默认', selectedTenantSlug: tenant.tenantSlug ?? null });
  },
  setTenantOptions: (tenants) => set((state) => {
    const matched = tenants.find((tenant) => tenant.tenantSlug === state.selectedTenantSlug) ?? tenants[0] ?? null;
    persistTenantSelection(matched);
    return {
      tenantOptions: tenants,
      selectedOrg: matched?.tenantName ?? '默认',
      selectedTenantSlug: matched?.tenantSlug ?? null,
    };
  }),
  clearTenantSelection: () => {
    persistTenantSelection(null);
    set({
      selectedOrg: '默认',
      selectedTenantSlug: null,
      tenantOptions: [],
    });
  },
}));
