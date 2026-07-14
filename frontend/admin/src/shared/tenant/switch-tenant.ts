import type { QueryClient } from '@tanstack/react-query';
import type { TenantResponse } from '@/shared/api';

export async function switchTenant(
  tenant: TenantResponse,
  selectTenant: (tenant: TenantResponse) => void,
  queryClient: QueryClient,
) {
  selectTenant(tenant);
  await queryClient.resetQueries();
}
