import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { switchTenant } from '@/shared/tenant/switch-tenant';

describe('switchTenant', () => {
  it('cancels old tenant requests and refreshes active queries for the selected tenant', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['jobs'], [{ id: 1 }]);
    const selectTenant = vi.fn();
    const cancelQueries = vi.spyOn(queryClient, 'cancelQueries');
    const removeQueries = vi.spyOn(queryClient, 'removeQueries');
    const resetQueries = vi.spyOn(queryClient, 'resetQueries');
    const tenant = { id: 2, tenantName: 'Beta', tenantSlug: 'beta' };

    await switchTenant(tenant, selectTenant, queryClient);

    expect(selectTenant).toHaveBeenCalledWith(tenant);
    expect(cancelQueries).toHaveBeenCalledOnce();
    expect(removeQueries).toHaveBeenCalledWith({ type: 'inactive' });
    expect(resetQueries).toHaveBeenCalledWith({ type: 'active' });
    expect(cancelQueries.mock.invocationCallOrder[0]).toBeLessThan(selectTenant.mock.invocationCallOrder[0]);
    expect(selectTenant.mock.invocationCallOrder[0]).toBeLessThan(removeQueries.mock.invocationCallOrder[0]);
    expect(removeQueries.mock.invocationCallOrder[0]).toBeLessThan(resetQueries.mock.invocationCallOrder[0]);
    expect(queryClient.getQueryData(['jobs'])).toBeUndefined();
  });
});
