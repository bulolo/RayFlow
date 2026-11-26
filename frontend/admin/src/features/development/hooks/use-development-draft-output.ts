'use client';

import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getListJobExecutionsQueryKey, type JobResponse, useGetJobExecution } from '@/shared/api';
import {
  buildExecutionOutputText,
  buildFallbackExecutionOutputText,
  isActiveExecutionStatus,
} from '@/features/development/lib/job-executions';

type DraftRunResult = {
  errorMessage: string | null;
  executionId: number | null;
};

export function useDevelopmentDraftOutput({
  enabled,
  selectedJob,
}: {
  enabled: boolean;
  selectedJob: JobResponse | null;
}) {
  const jobId = selectedJob?.id;
  const queryClient = useQueryClient();
  const request = useRef(0);
  const [output, setOutput] = useState<({ jobId: number; syncing: boolean } & DraftRunResult) | null>(null);
  const current = output?.jobId === jobId ? output : null;
  const executionId = current?.executionId;

  const execution = useGetJobExecution(jobId ?? 0, executionId ?? 0, {
    query: {
      enabled: enabled && Boolean(jobId && executionId),
      refetchInterval: (query) => isActiveExecutionStatus(query.state.data?.status) ? 3000 : false,
    },
  });
  const errorText = current?.errorMessage ?? execution.error?.message;
  const outputText = execution.data
    ? buildExecutionOutputText(execution.data, selectedJob)
    : errorText ? buildFallbackExecutionOutputText(errorText, selectedJob) : '';

  const reset = useCallback(() => {
    request.current += 1;
    setOutput(null);
  }, []);

  async function runWithOutput(runDraft: () => Promise<DraftRunResult>) {
    if (!jobId) return;
    const requestId = ++request.current;
    setOutput({ jobId, syncing: true, executionId: null, errorMessage: null });
    try {
      const result = await runDraft();
      if (request.current === requestId) setOutput({ jobId, syncing: false, ...result });
      void queryClient.invalidateQueries({ queryKey: getListJobExecutionsQueryKey(jobId) });
    } finally {
      if (request.current === requestId) {
        setOutput((current) => current?.syncing ? { ...current, syncing: false } : current);
      }
    }
  }

  return {
    outputLoading: Boolean(current?.syncing || (executionId && execution.isFetching && !execution.data)),
    outputText,
    reset,
    runWithOutput,
  };
}
