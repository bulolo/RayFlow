import { describe, expect, it } from 'vitest';
import type { JobResponse } from '@/shared/api';
import { canRunPublishedJob, runPublishedJobDisabledReason } from './use-development-job-actions';

function publishedJob(overrides: Partial<JobResponse> = {}): JobResponse {
  return {
    id: 7,
    jobType: 'SQL',
    executionMode: 'standalone',
    publishStatus: 'PUBLISHED',
    status: 'CREATED',
    ...overrides,
  };
}

describe('published job run eligibility', () => {
  it('rejects both submitting and running jobs', () => {
    expect(canRunPublishedJob(publishedJob({ status: 'SUBMITTING' }))).toBe(false);
    expect(canRunPublishedJob(publishedJob({ status: 'RUNNING' }))).toBe(false);
    expect(runPublishedJobDisabledReason(publishedJob({ status: 'SUBMITTING' }))).toBe('作业正在提交');
    expect(runPublishedJobDisabledReason(publishedJob({ status: 'RUNNING' }))).toBe('作业正在运行');
  });

  it('allows an idle standalone job with a published version', () => {
    expect(canRunPublishedJob(publishedJob())).toBe(true);
  });

  it('allows a published Shell job to run directly', () => {
    expect(canRunPublishedJob(publishedJob({
      jobType: 'SHELL',
      submitType: 'SSH',
      executionMode: 'remote-shell',
      serverConnectionId: 9,
    }))).toBe(true);
  });
});
