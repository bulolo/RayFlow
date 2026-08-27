import type { QueryClient } from '@tanstack/react-query';
import type { TenantSelection } from '@/shared/tenant/storage';

export async function switchTenant<TTenant extends TenantSelection>(
  tenant: TTenant,
  selectTenant: (tenant: TTenant) => void,
  queryClient: QueryClient,
) {
  await queryClient.cancelQueries();
  selectTenant(tenant);
  queryClient.removeQueries({ type: 'inactive' });
  await queryClient.resetQueries({ type: 'active' });
}
