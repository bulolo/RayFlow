import { describe, expect, it } from 'vitest';
import type { FlinkJobExportDocument } from '@/shared/api';
import {
  applyImportAlertMappings,
  applyImportPlacement,
  applyImportRuntimeMappings,
} from './use-development-job-transfer';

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

  it('maps every job using the same missing source runtime to the selected target runtime', () => {
    const result = applyImportRuntimeMappings(
      document,
      { prod: 9 },
      [{ id: 9, clusterName: 'development-k8s', clusterType: 'kubernetes', deploymentMode: 'application' }],
    );

    expect(result.jobs.map((job) => job.runtime)).toEqual([
      { name: 'development-k8s', clusterType: 'kubernetes', deploymentMode: 'application' },
      { name: 'development-k8s', clusterType: 'kubernetes', deploymentMode: 'application' },
    ]);
    expect(document.jobs.map((job) => job.runtime?.name)).toEqual(['prod', 'prod']);
  });

  it('maps every job using the same missing alert channel to the selected target channel', () => {
    const source = {
      ...document,
      jobs: document.jobs.map((job) => ({
        ...job,
        alertChannel: { name: 'test-wecom', type: 'wecom' },
      })),
    };
    const result = applyImportAlertMappings(
      source,
      { 'test-wecom': 7 },
      [{ id: 7, name: 'production-wecom', type: 'wecom', enabled: true }],
    );

    expect(result.jobs.map((job) => job.alertChannel)).toEqual([
      { name: 'production-wecom', type: 'wecom' },
      { name: 'production-wecom', type: 'wecom' },
    ]);
    expect(source.jobs.map((job) => job.alertChannel?.name)).toEqual(['test-wecom', 'test-wecom']);
  });
});
