import { afterEach, describe, expect, it, vi } from 'vitest';
import { deploymentJobFileLimit, exportDebeziumJob, exportStarRocksJob, importDebeziumJob, importStarRocksJob } from './deployment-job-transfer';

const debezium = { jobName: 'source-sqlserver', connectorClass: 'io.debezium.connector.sqlserver.SqlServerConnector', config: '{"database.hostname":"db","table.include.list":"dbo.orders"}', status: 'ACTIVE', description: '来源配置' };
const starrocks = { jobName: 'daily-sales', groupName: 'reports', sortOrder: 5, objectType: 'MATERIALIZED_VIEW', databaseName: 'scm', sqlContent: 'CREATE MATERIALIZED VIEW daily_sales AS SELECT 1', status: 'INACTIVE', description: '汇总' };
const documentFor = (kind: string, job: unknown, version = 1) => JSON.stringify({ format: 'rayflow-deployment-job', version, kind, job });

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function captureDownload() {
  vi.useFakeTimers();
  let contents: Blob | undefined;
  const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
  vi.stubGlobal('document', { createElement: () => link, body: { appendChild: vi.fn() } });
  vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => { contents = value as Blob; return 'blob:audit'; });
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  return { link, revoke, contents: () => contents };
}

describe('deployment job transfer', () => {
  it('round trips Debezium config and excludes deployment/tenant identifiers', async () => {
    const download = captureDownload();
    exportDebeziumJob({ ...debezium, id: 123, deployments: [{ connectorId: 99 }] });
    const file = await download.contents()!.text();
    expect(JSON.parse(file).job).not.toHaveProperty('id');
    expect(JSON.parse(file).job).not.toHaveProperty('deployments');
    const imported = importDebeziumJob(file);
    expect({ ...imported, config: JSON.parse(imported.config) }).toEqual({ ...debezium, config: JSON.parse(debezium.config) });
    expect(download.link.click).toHaveBeenCalledOnce();
    expect(download.link.remove).toHaveBeenCalledOnce();
    vi.runAllTimers();
    expect(download.revoke).toHaveBeenCalledWith('blob:audit');
  });

  it('round trips StarRocks SQL, group and order without deployment targets', async () => {
    const download = captureDownload();
    exportStarRocksJob({ ...starrocks, id: 456, deployments: [{ connectionId: 77 }] });
    const file = await download.contents()!.text();
    expect(importStarRocksJob(file)).toEqual(starrocks);
    expect(JSON.parse(file).job).not.toHaveProperty('id');
    expect(JSON.parse(file).job).not.toHaveProperty('deployments');
  });

  it('accepts UTF-8 BOM and Debezium config objects', () => {
    const result = importDebeziumJob('\uFEFF' + documentFor('debezium', { ...debezium, config: { key: 'value' } }));
    expect(JSON.parse(result.config)).toEqual({ key: 'value' });
  });

  it('ignores imported IDs instead of updating existing jobs or binding targets', () => {
    const imported = importStarRocksJob(documentFor('starrocks', { ...starrocks, id: 5, tenantId: 9, connectionId: 1, deployments: [{}] }));
    expect(imported).toEqual(starrocks);
  });

  it('rejects incompatible formats, kinds and versions', () => {
    for (const contents of ['not json', '[]', '{}', documentFor('starrocks', starrocks), documentFor('debezium', debezium, 2)]) {
      expect(() => importDebeziumJob(contents)).toThrow();
    }
    expect(() => importStarRocksJob(documentFor('debezium', debezium))).toThrow();
  });

  it('rejects invalid Debezium config and missing required fields', () => {
    for (const config of ['[1]', 'null', 'oops', '1', []]) {
      expect(() => importDebeziumJob(documentFor('debezium', { ...debezium, config }))).toThrow();
    }
    for (const patch of [{ jobName: '' }, { connectorClass: 42 }, { status: 'RUNNING' }, { description: {} }]) {
      expect(() => importDebeziumJob(documentFor('debezium', { ...debezium, ...patch }))).toThrow();
    }
  });

  it('rejects invalid StarRocks SQL, object type and order', () => {
    for (const patch of [{ sqlContent: ' ' }, { databaseName: '' }, { objectType: 'UNKNOWN' }, { sortOrder: 1.2 }, { sortOrder: 2147483648 }, { sortOrder: '1' }]) {
      expect(() => importStarRocksJob(documentFor('starrocks', { ...starrocks, ...patch }))).toThrow();
    }
  });

  it('rejects oversized exports so downloaded files stay importable', () => {
    captureDownload();
    expect(() => exportStarRocksJob({ ...starrocks, sqlContent: 'x'.repeat(deploymentJobFileLimit) })).toThrow('5 MB');
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('uses a safe bounded filename', () => {
    const download = captureDownload();
    exportStarRocksJob({ ...starrocks, jobName: '../任务/with:slashes' });
    expect(download.link.download).not.toMatch(/[/:]/);
    expect(download.link.download).toMatch(/\.json$/);
  });
});
