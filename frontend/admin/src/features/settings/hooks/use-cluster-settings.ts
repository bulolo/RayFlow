'use client';

import { useState, type FormEvent } from 'react';
import {
  type FlinkCluster,
  type FlinkClusterRequest,
  useCreateFlinkCluster,
  useListFlinkClusters,
} from '@/shared/api/generated';

const emptyClusterForm: FlinkCluster = {
  clusterName: '',
  clusterType: 'standalone',
  address: 'http://host.docker.internal:8081',
  gatewayAddress: '',
  description: '',
  status: 'RUNNING',
};

export function useClusterSettings(enabled: boolean) {
  const clusters = useListFlinkClusters(undefined, { query: { enabled } });
  const createCluster = useCreateFlinkCluster();
  const [form, setForm] = useState<FlinkCluster>(emptyClusterForm);

  async function handleCreateCluster(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data: FlinkClusterRequest = {
      clusterName: form.clusterName?.trim() ?? '',
      clusterType: form.clusterType ?? 'standalone',
      address: form.address?.trim() ?? '',
      gatewayAddress: form.gatewayAddress?.trim() || undefined,
      description: form.description?.trim(),
      status: form.status ?? 'RUNNING',
    };
    await createCluster.mutateAsync({ data });
    setForm(emptyClusterForm);
    await clusters.refetch();
  }

  async function refetchClusters() {
    return (await clusters.refetch()).data?.list ?? [];
  }

  return {
    clusters,
    createCluster,
    form,
    setForm,
    handleCreateCluster,
    refetchClusters,
  };
}
