import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { switchTenant } from '@/shared/tenant/switch-tenant';

describe('switchTenant', () => {
  it('selects the tenant before resetting cached queries', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['jobs'], [{ id: 1 }]);
    const selectTenant = vi.fn();
    const resetQueries = vi.spyOn(queryClient, 'resetQueries');
    const tenant = { id: 2, tenantName: 'Beta', tenantSlug: 'beta' };

    await switchTenant(tenant, selectTenant, queryClient);

    expect(selectTenant).toHaveBeenCalledWith(tenant);
    expect(resetQueries).toHaveBeenCalledOnce();
    expect(queryClient.getQueryData(['jobs'])).toBeUndefined();
  });
});
