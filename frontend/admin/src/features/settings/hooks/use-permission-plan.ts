'use client';

import { create } from 'zustand';
import { toast } from '@/lib/toast';
import { useTenantStore } from '@/stores/tenant-store';
import { useAuthStore } from '@/stores/auth-store';
import { createPermissionPlan, type PermissionPlan } from '../lib/permission-model';

// UI prototype only: memory state shared between the two panels, never persisted.
const emptyPlan = createPermissionPlan();
const usePreviewStore = create<{ plans: Record<string, PermissionPlan> }>(() => ({ plans: {} }));

export function usePermissionPlan() {
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug) ?? 'default';
  const accountId = useAuthStore((state) => state.user?.id);
  const scopeKey = `${accountId ?? 'anonymous'}:${tenantSlug}`;
  const plan = usePreviewStore((state) => state.plans[scopeKey] ?? emptyPlan);
  function update(change: (current: PermissionPlan) => PermissionPlan) {
    try {
      usePreviewStore.setState((state) => ({ plans: { ...state.plans, [scopeKey]: change(state.plans[scopeKey] ?? createPermissionPlan()) } }));
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '请检查角色配置');
      return false;
    }
  }
  return { plan, update, scopeKey };
}
