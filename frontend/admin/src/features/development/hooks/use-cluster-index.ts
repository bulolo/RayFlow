import { useMemo } from 'react';
import type { FlinkClusterResponse } from '@/shared/api/generated';

export function useClusterIndex(clusterList: FlinkClusterResponse[]) {
  const clusterNameById = useMemo(
    () => new Map(clusterList.map((cluster) => [cluster.id, cluster.clusterName])),
    [clusterList],
  );
  const clusterAddressById = useMemo(
    () => new Map(clusterList.map((cluster) => [cluster.id, cluster.address])),
    [clusterList],
  );

  return {
    clusterAddressById,
    clusterNameById,
  };
}
