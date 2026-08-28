import { describe, expect, it } from 'vitest';
import type { FlinkJobExportDocument } from '@/shared/api';
import { applyImportPlacement } from './use-development-job-transfer';

const document: FlinkJobExportDocument = {
  schemaVersion: 2,
  kind: 'RayFlowFlinkJobs',
  jobs: [
    { jobName: 'orders', jobGroup: 'source/streaming', runtime: { name: 'prod' } },
    { jobName: 'events', jobGroup: 'source/batch', runtime: { name: 'prod' } },
  ],
};

describe('applyImportPlacement', () => {
  it('places all jobs in the selected target directory', () => {
    const result = applyImportPlacement(document, 'TARGET', ' target / flink ');

    expect(result.jobs.map((job) => job.jobGroup)).toEqual(['target/flink', 'target/flink']);
    expect(document.jobs.map((job) => job.jobGroup)).toEqual(['source/streaming', 'source/batch']);
  });

  it('places jobs at root without recreating source directories by default', () => {
    expect(applyImportPlacement(document, 'TARGET', '').jobs.map((job) => job.jobGroup)).toEqual(['', '']);
  });

  it('preserves source directories only when explicitly requested', () => {
    expect(applyImportPlacement(document, 'PRESERVE', '')).toBe(document);
  });
});
