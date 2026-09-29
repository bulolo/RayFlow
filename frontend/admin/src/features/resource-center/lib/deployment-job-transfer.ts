import type { DebeziumCdcJobFormState } from './resource-center-forms';
import type { DebeziumCdcJob } from '../types/debezium-connectors';
import type { StarRocksDeploymentJob, StarRocksDeploymentJobForm } from '../types/starrocks-deployment-jobs';

export const deploymentJobFileLimit = 5 * 1024 * 1024;
type JobKind = 'debezium' | 'starrocks';

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('作业配置必须是 JSON 对象');
  return value as Record<string, unknown>;
}

function text(value: unknown, name: string, required = false): string {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || (required && !value.trim())) throw new Error(`${name}不能为空且必须为文本`);
  return value;
}

function status(value: unknown): string {
  const result = value ?? 'ACTIVE';
  if (result !== 'ACTIVE' && result !== 'INACTIVE') throw new Error('作业状态必须为 ACTIVE 或 INACTIVE');
  return result;
}

function debeziumForm(value: unknown): DebeziumCdcJobFormState {
  const job = record(value);
  const config = record(typeof job.config === 'string' ? JSON.parse(job.config) : job.config);
  return {
    jobName: text(job.jobName, '作业名称', true),
    connectorClass: text(job.connectorClass, '连接器类名', true),
    config: JSON.stringify(config, null, 2),
    description: text(job.description, '描述'),
    status: status(job.status),
  };
}

function starRocksForm(value: unknown): StarRocksDeploymentJobForm {
  const job = record(value);
  const objectType = text(job.objectType, '对象类型', true);
  if (!['MATERIALIZED_VIEW', 'TABLE', 'VIEW', 'DDL'].includes(objectType)) throw new Error('不支持的 StarRocks 对象类型');
  const sortOrder = job.sortOrder ?? 100;
  if (typeof sortOrder !== 'number' || !Number.isInteger(sortOrder) || sortOrder < -2147483648 || sortOrder > 2147483647) throw new Error('排序值必须为有效整数');
  return {
    jobName: text(job.jobName, '作业名称', true),
    groupName: text(job.groupName, '分组'),
    sortOrder,
    objectType,
    databaseName: text(job.databaseName, '目标数据库', true),
    sqlContent: text(job.sqlContent, 'SQL', true),
    status: status(job.status),
    description: text(job.description, '描述'),
  };
}

function readJob(contents: string, kind: JobKind): unknown {
  let document: Record<string, unknown>;
  try { document = record(JSON.parse(contents.replace(/^\uFEFF/, ''))); }
  catch { throw new Error('文件不是有效的作业 JSON'); }
  if (document.format !== 'rayflow-deployment-job' || document.version !== 1 || document.kind !== kind) {
    throw new Error(`请选择 RayFlow 导出的 ${kind === 'debezium' ? 'Debezium' : 'StarRocks'} 部署作业文件（格式版本 1）`);
  }
  return document.job;
}

export function importDebeziumJob(contents: string): DebeziumCdcJobFormState {
  return debeziumForm(readJob(contents, 'debezium'));
}

export function importStarRocksJob(contents: string): StarRocksDeploymentJobForm {
  return starRocksForm(readJob(contents, 'starrocks'));
}

function downloadJob(kind: JobKind, job: DebeziumCdcJobFormState | StarRocksDeploymentJobForm) {
  const contents = JSON.stringify({ format: 'rayflow-deployment-job', version: 1, kind, job }, null, 2);
  const blob = new Blob([contents], { type: 'application/json;charset=utf-8' });
  if (blob.size > deploymentJobFileLimit) throw new Error('作业配置超过 5 MB，无法导出');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `rayflow-${kind}-${job.jobName.replace(/[^\p{L}\p{N}._-]/gu, '_').slice(0, 100)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportDebeziumJob(job: DebeziumCdcJob) {
  downloadJob('debezium', debeziumForm(job));
}

export function exportStarRocksJob(job: StarRocksDeploymentJob) {
  downloadJob('starrocks', starRocksForm(job));
}
