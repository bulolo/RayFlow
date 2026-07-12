'use client';

import { useState, type FormEvent } from 'react';
import {
  type FlinkRuntimeResponse,
  type FlinkRuntimeRequest,
  useCreateFlinkRuntime,
  useListFlinkRuntimes,
} from '@/shared/api/generated';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from 'sonner';

const emptyRuntimeForm: FlinkRuntimeResponse = {
  clusterName: '',
  clusterType: 'standalone',
  address: 'http://host.docker.internal:8081',
  gatewayAddress: '',
  description: '',
  status: 'RUNNING',
};

export function useRuntimeSettings(enabled: boolean) {
  const runtimes = useListFlinkRuntimes(undefined, { query: { enabled, refetchOnMount: 'always' } });
  const createRuntime = useCreateFlinkRuntime();
  const [form, setForm] = useState<FlinkRuntimeResponse>(emptyRuntimeForm);

  async function handleCreateRuntime(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data: FlinkRuntimeRequest = {
      clusterName: form.clusterName?.trim() ?? '',
      clusterType: form.clusterType ?? 'standalone',
      address: form.address?.trim() ?? '',
      gatewayAddress: form.gatewayAddress?.trim() || undefined,
      description: form.description?.trim(),
      status: form.status ?? 'RUNNING',
    };
    try {
      await createRuntime.mutateAsync({ data });
      setForm(emptyRuntimeForm);
      await runtimes.refetch();
      toast.success('Flink 运行时已添加');
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Flink 运行时失败'));
    }
  }

  async function refetchRuntimes() {
    return (await runtimes.refetch()).data?.list ?? [];
  }

  return {
    runtimes,
    createRuntime,
    form,
    setForm,
    handleCreateRuntime,
    refetchRuntimes,
  };
}
