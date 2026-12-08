import { describe, expect, it } from 'vitest';
import type { JobExportDocument } from '@/shared/api';
import {
  applyImportAlertMappings,
  applyImportPlacement,
  applyImportRuntimeMappings,
  applyImportDatabaseMappings,
} from './use-development-job-transfer';

const document: JobExportDocument = {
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

  it('places jobs at root when target mode has no directory selected', () => {
    expect(applyImportPlacement(document, 'TARGET', '').jobs.map((job) => job.jobGroup)).toEqual(['', '']);
  });

  it('preserves source directories in preserve mode', () => {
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

  it('maps database jobs by engine when connection names and IDs overlap', () => {
    const source: JobExportDocument = {
      ...document,
      jobs: [
        { jobName: 'dim_check', jobType: 'STARROCKS_SQL', starRocks: { name: 'source-sr' } },
        { jobName: 'query', jobType: 'STARROCKS_SQL', dataSource: { name: 'source-sr', engine: 'POSTGRESQL' } },
      ],
    };

    const result = applyImportDatabaseMappings(
      source,
      { 'STARROCKS:source-sr': 12, 'POSTGRESQL:source-sr': 12 },
      [
        { id: 12, connectionName: 'target-sr', engine: 'STARROCKS' },
        { id: 12, connectionName: 'target-pg', engine: 'POSTGRESQL' },
      ],
    );

    expect(result.jobs[0].starRocks?.name).toBe('target-sr');
    expect(result.jobs[1].dataSource).toEqual({ name: 'target-pg', engine: 'POSTGRESQL' });
    expect(source.jobs[0].starRocks?.name).toBe('source-sr');
    expect(source.jobs[1].dataSource?.name).toBe('source-sr');
  });
});
