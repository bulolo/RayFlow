import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { switchTenant } from '@/shared/tenant/switch-tenant';

describe('switchTenant', () => {
  it('cancels old tenant requests before selecting the tenant and clearing cached queries', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['jobs'], [{ id: 1 }]);
    const selectTenant = vi.fn();
    const cancelQueries = vi.spyOn(queryClient, 'cancelQueries');
    const clear = vi.spyOn(queryClient, 'clear');
    const tenant = { id: 2, tenantName: 'Beta', tenantSlug: 'beta' };

    await switchTenant(tenant, selectTenant, queryClient);

    expect(selectTenant).toHaveBeenCalledWith(tenant);
    expect(cancelQueries).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledOnce();
    expect(cancelQueries.mock.invocationCallOrder[0]).toBeLessThan(selectTenant.mock.invocationCallOrder[0]);
    expect(selectTenant.mock.invocationCallOrder[0]).toBeLessThan(clear.mock.invocationCallOrder[0]);
    expect(queryClient.getQueryData(['jobs'])).toBeUndefined();
  });
});
