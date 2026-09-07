'use client';

import { Tooltip } from '@/components/ui';
import Image from 'next/image';
import { useRef, useState, type ReactNode } from 'react';
import { Activity, CheckCircle2, Database, ListTree, MoreHorizontal, Pause, Pencil, Play, RefreshCw, Rocket, RotateCcw, Search, Trash2, Unplug, XCircle } from 'lucide-react';
import { Badge, Button, Field, Modal, SelectField, Textarea } from '@/components/ui';
import { FloatingMenu } from '@/components/ui/floating-menu';
import { ColumnFilterHeader, SortHeader, type ColumnFilterOption, type SortOrder } from '@/components/data-display/table-column-controls';
import { TablePagination } from '@/components/data-display/table-shell';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import {
  deployableConnectors,
  deploymentsForConnector,
  uninstallableDeploymentsForConnector,
} from '@/features/resource-center/lib/debezium-connectors';
import {
  type DebeziumCdcJobFormState,
  type DebeziumConnectorFormState,
  formatJsonObject,
  parseJsonObject,
  validateJsonObject,
} from '@/features/resource-center/lib/resource-center-forms';
import { formatDateTime } from '@/shared/domain/resource-format';
import type {
  DebeziumCdcJob,
  DebeziumCdcJobDeployment,
  DebeziumCdcDetailRow,
  DebeziumConnector,
  DebeziumRemoteConnector,
  DebeziumRemoteConnectorTask,
} from '@/features/resource-center/types/debezium-connectors';
import { getErrorMessage } from '@/lib/error-message';

const debeziumConnectorTypeOptions = [
  { label: 'MySQL', value: 'mysql', connectorClass: 'io.debezium.connector.mysql.MySqlConnector' },
  { label: 'SQL Server', value: 'sqlserver', connectorClass: 'io.debezium.connector.sqlserver.SqlServerConnector' },
  { label: 'PostgreSQL', value: 'postgresql', connectorClass: 'io.debezium.connector.postgresql.PostgresConnector' },
  { label: 'Oracle', value: 'oracle', connectorClass: 'io.debezium.connector.oracle.OracleConnector' },
  { label: 'MongoDB', value: 'mongodb', connectorClass: 'io.debezium.connector.mongodb.MongoDbConnector' },
  { label: '自定义', value: 'custom', connectorClass: '' },
];

function DebeziumCompactTabButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-bold transition ${
        active ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-800'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

export function SearchInput({ onChange, placeholder, value }: { onChange: (value: string) => void; placeholder: string; value: string }) {
  return (
    <div className="relative max-w-sm">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
      />
    </div>
  );
}

export function EmptyRow({ message }: { message: string }) {
  return <div className="px-5 py-12 text-center text-sm font-medium text-slate-400">{message}</div>;
}

function DebeziumJobMenuButton({
  danger = false,
  disabled,
  icon,
  label,
  onClick,
}: {
  danger?: boolean;
  disabled?: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex h-8 w-full items-center gap-2 px-3 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
        danger ? 'text-rose-600 hover:bg-rose-50' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

type TopicConfigItem = {
  key: string;
  label: string;
  value: string;
};

function readConfigValue(config: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = config[key];
    if (value !== undefined && value !== null && String(value).trim()) {
      return { key, value: String(value) };
    }
  }
  return null;
}

function readFirstMatchingConfigValue(config: Record<string, unknown>, pattern: RegExp) {
  for (const [key, value] of Object.entries(config)) {
    if (pattern.test(key) && value !== undefined && value !== null && String(value).trim()) {
      return { key, value: String(value) };
    }
  }
  return null;
}

function formatDurationMs(value: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return value;
  if (amount === 0) return '0ms';
  const units = [
    { label: 'd', ms: 86_400_000 },
    { label: 'h', ms: 3_600_000 },
    { label: 'm', ms: 60_000 },
    { label: 's', ms: 1_000 },
  ];
  const unit = units.find((item) => amount >= item.ms && amount % item.ms === 0);
  return unit ? `${amount / unit.ms}${unit.label}` : `${amount}ms`;
}

function formatBytes(value: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return value;
  const units = [
    { label: 'GB', size: 1024 ** 3 },
    { label: 'MB', size: 1024 ** 2 },
    { label: 'KB', size: 1024 },
  ];
  const unit = units.find((item) => amount >= item.size && amount % item.size === 0);
  return unit ? `${amount / unit.size}${unit.label}` : `${amount}B`;
}

function topicConfigItems(configText?: string): TopicConfigItem[] {
  const config = parseJsonObject(configText);
  const candidates = [
    { label: 'cleanup', formatter: (value: string) => value, keys: ['topic.creation.default.cleanup.policy', 'cleanup.policy'] },
    { label: 'retention', formatter: formatDurationMs, keys: ['topic.creation.default.retention.ms', 'retention.ms'] },
    { label: 'bytes', formatter: formatBytes, keys: ['topic.creation.default.retention.bytes', 'retention.bytes'] },
    { label: 'partitions', formatter: (value: string) => value, keys: ['topic.creation.default.partitions', 'num.partitions'] },
    { label: 'replicas', formatter: (value: string) => value, keys: ['topic.creation.default.replication.factor', 'replication.factor'] },
    { label: 'segment', formatter: formatDurationMs, keys: ['topic.creation.default.segment.ms', 'segment.ms'] },
    { label: 'delete.retention', formatter: formatDurationMs, keys: ['topic.creation.default.delete.retention.ms', 'delete.retention.ms'] },
  ];
  return candidates.flatMap((candidate) => {
    const entry = readConfigValue(config, ...candidate.keys);
    return entry ? [{ key: entry.key, label: candidate.label, value: candidate.formatter(entry.value) }] : [];
  });
}

function sourceAndTargetItems(configText?: string): TopicConfigItem[] {
  const config = parseJsonObject(configText);
  const source = readConfigValue(
    config,
    'table.include.list',
    'collection.include.list',
    'schema.include.list',
    'database.include.list',
    'database.names',
    'database.dbname',
  );
  const routedTarget = readFirstMatchingConfigValue(config, /^transforms\.[^.]+\.topic\.replacement$/);
  const target = routedTarget;
  return [
    ...(source ? [{ key: source.key, label: '源表', value: source.value }] : []),
    ...(target ? [{ key: target.key, label: '目标表', value: target.value }] : []),
  ];
}

function SourceTargetSummary({ config }: { config?: string }) {
  const items = sourceAndTargetItems(config);
  if (!items.length) {
    return <span className="text-xs font-medium text-slate-400">-</span>;
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {items.map((item) => (
        <Tooltip key={item.key} asChild content={`${item.key}: ${item.value}`}>
          <div className="flex min-w-0 items-start gap-1.5 text-[11px] font-medium leading-4 text-slate-500">
            <span className="shrink-0 font-bold text-slate-400">{item.label}</span>
            <span className="min-w-0 truncate">{item.value}</span>
          </div>
        </Tooltip>
      ))}
    </div>
  );
}

function TopicConfigSummary({ config }: { config?: string }) {
  const items = topicConfigItems(config);
  if (!items.length) {
    return <span className="text-xs font-medium text-slate-400">未配置</span>;
  }
  return (
    <div className="flex min-w-0 flex-nowrap gap-1.5 overflow-hidden">
      {items.slice(0, 2).map((item) => (
        <Tooltip key={item.key} asChild content={`${item.key}: ${item.value}`}>
          <span className="inline-flex max-w-[9.5rem] shrink-0 items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
            <span className="shrink-0 text-slate-400">{item.label}</span>
            <span className="mx-1 text-slate-300">=</span>
            <span className="min-w-0 truncate">{item.value}</span>
          </span>
        </Tooltip>
      ))}
      {items.length > 2 ? (
        <Tooltip asChild content={items.slice(2).map((item) => `${item.key}: ${item.value}`).join('\n')}>
          <span className="inline-flex shrink-0 items-center rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[11px] font-bold text-slate-400">
            +{items.length - 2}
          </span>
        </Tooltip>
      ) : null}
    </div>
  );
}

function connectorLogoMeta(connectorClass?: string) {
  const normalized = (connectorClass ?? '').toLowerCase();
  if (normalized.includes('mysql')) {
    return { alt: 'MySQL', src: '/logos/databases/mysql.svg' };
  }
  if (normalized.includes('sqlserver')) {
    return { alt: 'SQL Server', src: '/logos/databases/sql-server.svg' };
  }
  if (normalized.includes('postgres')) {
    return { alt: 'PostgreSQL', src: '/logos/databases/postgresql.svg' };
  }
  return null;
}

function ConnectorLogo({ connectorClass }: { connectorClass?: string }) {
  const label = connectorClassDisplayName(connectorClass);
  const logo = connectorLogoMeta(connectorClass);
  return (
    <Tooltip asChild content={label}>
      <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-600">
        {logo ? (
          <Image alt={logo.alt} src={logo.src} width={20} height={20} className="h-5 w-5 object-contain" />
        ) : (
          <Database className="h-3.5 w-3.5" />
        )}
      </span>
    </Tooltip>
  );
}

export type DebeziumJobSortField = 'jobName' | 'updatedAt';
export type DebeziumJobStatusFilter = 'all' | 'ACTIVE' | 'INACTIVE';
export type DebeziumDeploymentStatusFilter = 'all' | 'DEPLOYED' | 'FAILED' | 'UNINSTALLED' | 'NONE';

const debeziumJobStatusFilterOptions: Array<ColumnFilterOption<DebeziumJobStatusFilter>> = [
  { key: 'all', label: '全部状态' },
  { key: 'ACTIVE', label: '启用' },
  { key: 'INACTIVE', label: '停用' },
];

const debeziumDeploymentStatusFilterOptions: Array<ColumnFilterOption<DebeziumDeploymentStatusFilter>> = [
  { key: 'all', label: '全部部署' },
  { key: 'DEPLOYED', label: '已部署' },
  { key: 'FAILED', label: '部署失败' },
  { key: 'UNINSTALLED', label: '已卸载' },
  { key: 'NONE', label: '未部署' },
];

function DebeziumDeploymentJobsPanel({
  connector,
  connectorRows,
  failedDeploymentCount,
  jobKeyword,
  jobPage,
  jobPageCount,
  jobPageSize,
  jobStatusFilter,
  jobSortField,
  jobSortOrder,
  jobTotal,
  deploymentStatusFilter,
  jobs,
  onCreateJob,
  onDeleteJob,
  onDeployJob,
  onEditJob,
  onJobCdcCheck,
  onJobKeywordChange,
  onJobPageChange,
  onJobPageSizeChange,
  onJobStatusFilterChange,
  onJobSortChange,
  onDeploymentStatusFilterChange,
  onJobStatusSync,
  onSyncAllJobs,
  onSyncAllJobSourceCdc,
  onUninstallJob,
  onViewCdcDetail,
  onViewDeploymentJob,
  saving,
}: {
  connector: DebeziumConnector | null;
  connectorRows: DebeziumConnector[];
  failedDeploymentCount: number;
  jobKeyword: string;
  jobPage: number;
  jobPageCount: number;
  jobPageSize: number;
  jobStatusFilter: DebeziumJobStatusFilter;
  jobSortField: DebeziumJobSortField;
  jobSortOrder: SortOrder;
  jobTotal: number;
  deploymentStatusFilter: DebeziumDeploymentStatusFilter;
  jobs: DebeziumCdcJob[];
  onCreateJob: () => void;
  onDeleteJob: (job: DebeziumCdcJob) => void;
  onDeployJob: (job: DebeziumCdcJob) => void;
  onEditJob: (job: DebeziumCdcJob) => void;
  onJobCdcCheck: (job: DebeziumCdcJob) => void;
  onJobKeywordChange: (value: string) => void;
  onJobPageChange: (page: number) => void;
  onJobPageSizeChange: (size: number) => void;
  onJobStatusFilterChange: (value: DebeziumJobStatusFilter) => void;
  onJobSortChange: (field: DebeziumJobSortField) => void;
  onDeploymentStatusFilterChange: (value: DebeziumDeploymentStatusFilter) => void;
  onJobStatusSync: (job: DebeziumCdcJob) => void;
  onSyncAllJobs: () => void;
  onSyncAllJobSourceCdc: () => void;
  onUninstallJob: (job: DebeziumCdcJob) => void;
  onViewCdcDetail: (job: DebeziumCdcJob) => void;
  onViewDeploymentJob: (job: DebeziumCdcJob) => void;
  saving: boolean;
}) {
  const connectorId = connector?.id;
  const visibleJobs = jobs;
  const [actionMenuJobId, setActionMenuJobId] = useState<number | null>(null);
  const actionMenuTriggerRef = useRef<HTMLElement | null>(null);

  return (
    <div className="min-w-0 bg-white">
      <div className="flex flex-col gap-3 border-b border-border-subtle p-4 md:flex-row md:items-center md:justify-between">
        <div className="relative max-w-sm flex-1">
          <SearchInput onChange={onJobKeywordChange} placeholder="搜索部署作业、描述或连接器类型" value={jobKeyword} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-400">本页异常 {failedDeploymentCount}</span>
          <Button size="sm" disabled={saving || !connectorRows.length || !jobs.length} onClick={onSyncAllJobs}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" />
            一键同步状态
          </Button>
          <Button size="sm" disabled={saving || !jobs.length} onClick={onSyncAllJobSourceCdc}>
            <Activity className="mr-1 h-3.5 w-3.5" />
            源表 CDC 检测
          </Button>
          <Button size="sm" variant="primary" onClick={onCreateJob}>添加部署作业</Button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <div className="w-full">
          <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1.05fr)_minmax(0,1.2fr)_minmax(7.5rem,0.8fr)_4.75rem_5.75rem_6.75rem_7.5rem] items-center gap-3 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
            <SortHeader field="jobName" label="作业名称" onChange={onJobSortChange} sortField={jobSortField} sortOrder={jobSortOrder} />
            <span>源 / 目标</span>
            <span>Topic 策略</span>
            <ColumnFilterHeader
              activeValue={deploymentStatusFilter}
              label="当前连接部署"
              onChange={onDeploymentStatusFilterChange}
              options={debeziumDeploymentStatusFilterOptions}
            />
            <span>源表 CDC</span>
            <ColumnFilterHeader
              activeValue={jobStatusFilter}
              label="作业状态"
              onChange={onJobStatusFilterChange}
              options={debeziumJobStatusFilterOptions}
            />
            <SortHeader field="updatedAt" label="更新时间" onChange={onJobSortChange} sortField={jobSortField} sortOrder={jobSortOrder} />
            <span className="text-right">操作</span>
          </div>
          {visibleJobs.length ? visibleJobs.map((row) => {
            const deployments = deploymentsForConnector(row, connectorId);
            const hasUninstallableDeployment = uninstallableDeploymentsForConnector(row, connectorId).length > 0;
            const hasDeployableConnector = connectorId ? deployableConnectors(row, connectorRows).some((item) => item.id === connectorId) : deployableConnectors(row, connectorRows).length > 0;
            const deployDisabledReason = row.status === 'INACTIVE' ? '作业已停用' : hasDeployableConnector ? '部署到当前连接器' : '已部署到当前连接器';
            return (
              <div
                key={row.id}
                className="grid cursor-pointer grid-cols-[minmax(0,1.35fr)_minmax(0,1.05fr)_minmax(0,1.2fr)_minmax(7.5rem,0.8fr)_4.75rem_5.75rem_6.75rem_7.5rem] items-center gap-3 border-b border-border-subtle px-5 py-2.5 last:border-b-0 text-sm transition hover:bg-slate-50"
                onClick={() => onEditJob(row)}
              >
                <div className="flex min-w-0 items-start gap-2">
                  <ConnectorLogo connectorClass={row.connectorClass} />
                  <div className="min-w-0">
                    <Tooltip asChild content={row.jobName}><div className="truncate font-bold text-slate-900">{row.jobName}</div></Tooltip>
                    {row.description ? <Tooltip asChild content={row.description}><div className="mt-1 truncate text-xs font-medium text-slate-400">{row.description}</div></Tooltip> : null}
                  </div>
                </div>
                <SourceTargetSummary config={row.config} />
                <TopicConfigSummary config={row.config} />
                <DeploymentSummary deployments={deployments} />
                <Tooltip asChild content={row.cdcCheckedAt ? `检测时间：${formatDateTime(row.cdcCheckedAt)}` : undefined}><button
                  type="button"
                  disabled={!row.cdcDetail}
                  onClick={(event) => {
                    event.stopPropagation();
                    onViewCdcDetail(row);
                  }}
                  className="w-fit bg-transparent p-0 text-left disabled:cursor-default"

                >
                  <CdcStatusBadge status={row.cdcStatus} />
                </button></Tooltip>
                <DebeziumJobStatusBadge status={row.status} />
                <Tooltip asChild content={formatDateTime(row.updatedAt)}><span className="min-w-0 break-words text-xs font-medium text-slate-500">{formatDateTime(row.updatedAt)}</span></Tooltip>
                <span className="flex justify-end gap-2" onClick={(event) => event.stopPropagation()}>
                  <ResourceActionButton disabled={saving || row.status === 'INACTIVE' || !hasDeployableConnector} label={deployDisabledReason} onClick={() => onDeployJob(row)}><Rocket className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton disabled={saving || !hasUninstallableDeployment} label="从当前连接器卸载" onClick={() => onUninstallJob(row)}><Unplug className="h-3.5 w-3.5" /></ResourceActionButton>
                  <ResourceActionButton disabled={!row.deployments?.length} label="部署详情" onClick={() => onViewDeploymentJob(row)}><ListTree className="h-3.5 w-3.5" /></ResourceActionButton>
                  <div className="relative">
                    <ResourceActionButton
                      label="更多操作"
                      onClick={(event) => {
                        actionMenuTriggerRef.current = event.currentTarget;
                        setActionMenuJobId(actionMenuJobId === row.id ? null : row.id ?? null);
                      }}
                    ><MoreHorizontal className="h-3.5 w-3.5" /></ResourceActionButton>
                    <FloatingMenu
                      align="end"
                      className="overflow-hidden py-1 text-left"
                      onClose={() => setActionMenuJobId(null)}
                      open={actionMenuJobId === row.id}
                      triggerRef={actionMenuTriggerRef}
                      width={176}
                    >
                        <DebeziumJobMenuButton disabled={saving || !row.id} icon={<Activity className="h-3.5 w-3.5" />} label="源表 CDC 检测" onClick={() => { setActionMenuJobId(null); onJobCdcCheck(row); }} />
                        <DebeziumJobMenuButton disabled={saving || !connectorRows.length} icon={<RefreshCw className="h-3.5 w-3.5" />} label="同步部署状态" onClick={() => { setActionMenuJobId(null); onJobStatusSync(row); }} />
                        <DebeziumJobMenuButton icon={<Pencil className="h-3.5 w-3.5" />} label="编辑" onClick={() => { setActionMenuJobId(null); onEditJob(row); }} />
                        <DebeziumJobMenuButton danger icon={<Trash2 className="h-3.5 w-3.5" />} label="删除" onClick={() => { setActionMenuJobId(null); onDeleteJob(row); }} />
                    </FloatingMenu>
                  </div>
                </span>
              </div>
            );
          }) : (
            <EmptyRow message={jobTotal === 0 && !jobKeyword.trim() ? '暂无部署作业，请先添加配置。' : '没有匹配的部署作业'} />
          )}
        </div>
      </div>
      <TablePagination
        disabled={saving}
        end={Math.min(jobPage * jobPageSize, jobTotal)}
        onPageChange={onJobPageChange}
        onPageSizeChange={onJobPageSizeChange}
        page={jobPage}
        pageCount={jobPageCount}
        pageSize={jobPageSize}
        start={jobTotal === 0 ? 0 : (jobPage - 1) * jobPageSize + 1}
        total={jobTotal}
      />
    </div>
  );
}

function DebeziumJobStatusBadge({ status }: { status?: string }) {
  const normalized = (status ?? '').toUpperCase();
  if (normalized === 'ACTIVE') {
    return <span><Badge tone="success" className="font-semibold">启用</Badge></span>;
  }
  if (normalized === 'INACTIVE') {
    return <span><Badge tone="neutral" className="font-semibold">停用</Badge></span>;
  }
  return <span><Badge tone="warning" className="font-semibold">{status || '未知'}</Badge></span>;
}

function CdcStatusBadge({ status }: { status?: string }) {
  const normalized = (status ?? '').toLowerCase();
  const meta = normalized === 'enabled'
    ? { label: '已开启', className: 'border-emerald-200 bg-emerald-50 text-emerald-700', icon: <CheckCircle2 className="h-3 w-3" /> }
    : normalized === 'partial'
      ? { label: '部分开启', className: 'border-amber-200 bg-amber-50 text-amber-700', icon: <Activity className="h-3 w-3" /> }
      : normalized === 'disabled'
        ? { label: '未开启', className: 'border-red-200 bg-red-50 text-red-700', icon: <XCircle className="h-3 w-3" /> }
        : normalized === 'error'
          ? { label: '检测异常', className: 'border-slate-200 bg-slate-50 text-slate-600', icon: <XCircle className="h-3 w-3" /> }
          : { label: '未检测', className: 'border-slate-200 bg-white text-slate-400', icon: <Activity className="h-3 w-3" /> };
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${meta.className}`}>{meta.icon}{meta.label}</span>;
}

function DeploymentSummary({ deployments }: { deployments: DebeziumCdcJobDeployment[] }) {
  if (!deployments.length) {
    return <span className="text-xs font-semibold text-slate-400">未部署</span>;
  }
  const visibleDeployments = deployments.slice(0, 2);
  const extraCount = deployments.length - visibleDeployments.length;
  return (
    <div className="grid gap-1">
      {visibleDeployments.map((deployment) => (
        <div key={deployment.id ?? `${deployment.connectorId}-${deployment.remoteName}`} className="min-w-0">
          <DeploymentStatusBadge status={deployment.deploymentStatus} />
          <Tooltip asChild content={deployment.connectUrl}><div className="mt-0.5 truncate text-[11px] font-semibold text-slate-400">
            {deployment.connectorName ?? deployment.connectUrl ?? '未知服务'}
          </div></Tooltip>
        </div>
      ))}
      {extraCount > 0 ? <div className="text-[11px] font-semibold text-slate-400">另有 {extraCount} 个部署</div> : null}
    </div>
  );
}

function DeploymentStatusBadge({ status }: { status?: string }) {
  const normalized = (status ?? '').toUpperCase();
  const className = normalized === 'DEPLOYED'
    ? 'border-blue-200 bg-blue-50 text-blue-700'
    : normalized === 'FAILED'
      ? 'border-red-200 bg-red-50 text-red-700'
      : normalized === 'UNINSTALLED'
        ? 'border-slate-200 bg-slate-50 text-slate-600'
        : 'border-amber-200 bg-amber-50 text-amber-700';
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${className}`}>{deploymentStatusLabel(status)}</span>;
}

function InfoTile({ label, value }: { label: string; value?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 break-all text-xs font-semibold text-slate-600">{value || '-'}</div>
    </div>
  );
}

function AssociatedJobBadge({ jobName }: { jobName?: string }) {
  if (!jobName) {
    return <span className="inline-flex w-fit rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-500">外部任务</span>;
  }
  return (
    <span className="min-w-0">
      <span className="inline-flex max-w-full rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700">
        <span className="truncate">{jobName}</span>
      </span>
    </span>
  );
}

export function DebeziumConnectorFormModal({
  disabled,
  form,
  onFormChange,
  onOpenChange,
  onSubmit,
  open,
  submitLabel,
  title,
}: {
  disabled?: boolean;
  form: DebeziumConnectorFormState;
  onFormChange: (form: DebeziumConnectorFormState) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const canSubmit = Boolean(form.connectorName.trim() && form.connectUrl.trim());

  return (
    <Modal disabled={disabled} submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="服务名称" value={form.connectorName} onChange={(event) => onFormChange({ ...form, connectorName: event.target.value })} placeholder="connect-dev" required error={open && !form.connectorName.trim() ? '请输入服务名称' : undefined} />
        <Field label="Kafka Connect 地址" value={form.connectUrl} onChange={(event) => onFormChange({ ...form, connectUrl: event.target.value })} placeholder="http://kafka-connect:8083" required error={open && !form.connectUrl.trim() ? '请输入 Kafka Connect 地址' : undefined} />
        <Field label="Offset Storage Topic" value={form.offsetStorageTopic ?? ''} onChange={(event) => onFormChange({ ...form, offsetStorageTopic: event.target.value })} placeholder="offset.storage.topic" />
        <SelectField
          label="启用状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="开发环境 Kafka Connect" />
      </div>
    </Modal>
  );
}

export function DebeziumCdcJobFormModal({
  disabled,
  form,
  onFormChange,
  onOpenChange,
  onSubmit,
  open,
  submitLabel,
  title,
}: {
  disabled?: boolean;
  form: DebeziumCdcJobFormState;
  onFormChange: (form: DebeziumCdcJobFormState) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const configError = open ? validateJsonObject(form.config) : undefined;
  const canSubmit = Boolean(form.jobName.trim() && form.connectorClass.trim() && form.config.trim() && !configError);
  const selectedConnectorType = debeziumConnectorTypeOptions.find((option) => option.connectorClass && option.connectorClass === form.connectorClass)?.value ?? 'custom';

  return (
    <Modal disabled={disabled} size="xl" submitDisabled={disabled || !canSubmit} onOpenChange={onOpenChange} open={open} submitLabel={submitLabel} title={title} onSubmit={onSubmit}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="作业名称" value={form.jobName} onChange={(event) => onFormChange({ ...form, jobName: event.target.value })} placeholder="mysql-inventory" required error={open && !form.jobName.trim() ? '请输入部署作业名称' : undefined} />
        <SelectField
          label="连接器类型"
          value={selectedConnectorType}
          onValueChange={(value) => {
            const option = debeziumConnectorTypeOptions.find((item) => item.value === value);
            onFormChange({ ...form, connectorClass: option?.connectorClass ?? '' });
          }}
          required
          options={debeziumConnectorTypeOptions.map((option) => ({ label: option.label, value: option.value }))}
        />
        <div className="md:col-span-2">
          {selectedConnectorType === 'custom' ? (
            <Field label="自定义连接器类名" value={form.connectorClass} onChange={(event) => onFormChange({ ...form, connectorClass: event.target.value })} placeholder="io.debezium.connector.mysql.MySqlConnector" required error={open && !form.connectorClass.trim() ? '请输入连接器类名' : undefined} />
          ) : (
            <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
              <div className="text-xs font-bold text-muted-foreground">连接器驱动</div>
              <div className="mt-1 text-sm font-semibold text-slate-700">将使用 {connectorClassDisplayName(form.connectorClass)} Debezium 连接器</div>
            </div>
          )}
        </div>
        <SelectField
          label="作业状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <Field label="描述" value={form.description ?? ''} onChange={(event) => onFormChange({ ...form, description: event.target.value })} placeholder="MySQL inventory 部署作业" />
        <div className="md:col-span-2">
          <Textarea
            className="min-h-72 font-mono text-xs"
            error={configError || (open && !form.config.trim() ? '请输入部署配置 JSON' : undefined)}
            hint="填写 Kafka Connect 的 config JSON 对象，不要包外层 { name, config }，也不需要写 name；连接器类型会由上方选择自动写入 connector.class。"
            label="部署配置 JSON（config）"
            onBlur={() => {
              if (!configError && form.config.trim()) {
                onFormChange({ ...form, config: formatJsonObject(form.config) });
              }
            }}
            onChange={(event) => onFormChange({ ...form, config: event.target.value })}
            required
            spellCheck={false}
            value={form.config}
          />
        </div>
      </div>
    </Modal>
  );
}

export function DeployCdcJobModal({
  connectorKeyword,
  connectors,
  disabled,
  job,
  mode,
  offsetStorageTopic,
  onClose,
  onConnectorChange,
  onConnectorKeywordChange,
  onModeChange,
  onOffsetStorageTopicChange,
  onSubmit,
  selectedConnectorId,
}: {
  connectorKeyword: string;
  connectors: DebeziumConnector[];
  disabled?: boolean;
  job: DebeziumCdcJob | null;
  mode: 'normal' | 'recovery' | 'initial' | 'reset-initial';
  offsetStorageTopic: string;
  onClose: () => void;
  onConnectorChange: (value: string) => void;
  onConnectorKeywordChange: (value: string) => void;
  onModeChange: (value: 'normal' | 'recovery' | 'initial' | 'reset-initial') => void;
  onOffsetStorageTopicChange: (value: string) => void;
  onSubmit: () => void;
  selectedConnectorId: string;
}) {
  const selectedConnector = connectors.find((connector) => String(connector.id) === selectedConnectorId);
  const resetTopic = offsetStorageTopic || selectedConnector?.offsetStorageTopic || '';

  return (
    <Modal
      disabled={disabled}
      onOpenChange={(open) => { if (!open) onClose(); }}
      onSubmit={onSubmit}
      open={Boolean(job)}
      submitDisabled={disabled || !selectedConnectorId || (mode === 'reset-initial' && !resetTopic.trim())}
      submitLabel={mode === 'reset-initial' ? '重置并部署' : '部署'}
      title={`部署作业${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      <div className="grid gap-4">
        <Field
          label="搜索 Debezium 连接器"
          value={connectorKeyword}
          onChange={(event) => onConnectorKeywordChange(event.target.value)}
          placeholder="输入连接器名称或地址"
        />
        <SelectField
          label="目标 Debezium 连接器"
          value={selectedConnectorId}
          onValueChange={onConnectorChange}
          required
          options={connectors.filter((connector): connector is DebeziumConnector & { id: number } => Boolean(connector.id)).map((connector) => ({
            label: `${connector.connectorName} · ${connector.connectUrl}`,
            value: String(connector.id),
          }))}
        />
        <SelectField
          label="部署模式"
          value={mode}
          onValueChange={(value) => onModeChange(value as 'normal' | 'recovery' | 'initial' | 'reset-initial')}
          options={[
            { label: '正常部署（使用配置中的 snapshot.mode）', value: 'normal' },
            { label: '恢复部署（schema_only_recovery）', value: 'recovery' },
            { label: '全量重跑（initial）', value: 'initial' },
            { label: '重置后全量重跑', value: 'reset-initial' },
          ]}
        />
        {mode === 'reset-initial' ? (
          <Field
            label="Offset Storage Topic"
            value={resetTopic}
            onChange={(event) => onOffsetStorageTopicChange(event.target.value)}
            placeholder="当前 Debezium 连接器的 offset.storage.topic"
            required
            error={!resetTopic.trim() ? '请先在 Debezium 连接器上配置 offset storage topic' : undefined}
          />
        ) : null}
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold leading-5 text-amber-800">
          部署后会在所选 Debezium 连接器上创建同名 connector；重置模式会先清除该连接器的 offset 和 schema history。
        </div>
      </div>
    </Modal>
  );
}

export function DeploymentDetailsModal({ job, onClose }: { job: DebeziumCdcJob | null; onClose: () => void }) {
  const deployments = job?.deployments ?? [];

  return (
    <Modal
      onOpenChange={(open) => { if (!open) onClose(); }}
      open={Boolean(job)}
      showSubmit={false}
      size="wide"
      title={`部署详情${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      {!deployments.length ? (
        <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">该部署作业还没有部署记录。</div>
      ) : (
        <div className="grid gap-3">
          {deployments.map((deployment) => (
            <div key={deployment.id ?? `${deployment.connectorId}-${deployment.remoteName}`} className="rounded-xl border border-border-subtle bg-white p-4 shadow-sm">
              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div className="min-w-0">
                  <div className="break-words text-sm font-bold text-slate-900">{deployment.connectorName ?? '未知服务'}</div>
                  <div className="mt-1 break-all text-xs font-semibold text-slate-500">{deployment.connectUrl ?? '-'}</div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <DeploymentStatusBadge status={deployment.deploymentStatus} />
                  {deployment.remoteState ? <RemoteStateBadge state={deployment.remoteState} /> : null}
                </div>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                <InfoTile label="远端名称" value={deployment.remoteName ?? '-'} />
                <InfoTile label="部署时间" value={formatDateTime(deployment.deployedAt)} />
                <InfoTile label="更新时间" value={formatDateTime(deployment.updatedAt)} />
              </div>
              {deployment.lastError ? (
                <div className="mt-3 rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-xs font-semibold leading-5 text-red-700">
                  {deployment.lastError}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

export function SourceCdcDetailsModal({ job, onClose }: { job: DebeziumCdcJob | null; onClose: () => void }) {
  const detail = normalizeCdcDetail(job?.cdcDetail);

  return (
    <Modal
      onOpenChange={(open) => { if (!open) onClose(); }}
      open={Boolean(job)}
      showSubmit={false}
      size="wide"
      title={`SQL Server 源表 CDC 状态${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      <div className="grid gap-3">
        <div className="grid gap-3 md:grid-cols-3">
          <InfoTile label="检测状态" value={cdcStatusLabel(job?.cdcStatus)} />
          <InfoTile label="检测时间" value={formatDateTime(job?.cdcCheckedAt)} />
          <InfoTile label="连接器类型" value={connectorClassDisplayName(job?.connectorClass)} />
        </div>
        {!detail.length ? (
          <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">该部署作业还没有 CDC 检测明细。</div>
        ) : detail[0]?.error ? (
          <div className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{detail[0].error}</div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-border-subtle">
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 py-2 text-xs font-semibold text-slate-500">
              <span>Schema</span>
              <span>源表</span>
              <span>CDC 状态</span>
            </div>
            {detail.map((row, index) => (
              <div key={`${row.schema ?? '-'}-${row.table ?? '-'}-${index}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem] items-center gap-4 border-b border-border-subtle px-5 py-3 text-sm last:border-b-0">
                <span className="min-w-0 break-words font-semibold text-slate-700">{row.schema ?? '-'}</span>
                <span className="min-w-0 break-words text-slate-600">{row.table ?? '-'}</span>
                <span className={row.cdc ? 'font-bold text-emerald-600' : 'font-bold text-red-600'}>{row.cdc ? '已开启' : '未开启'}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

function normalizeCdcDetail(detail: DebeziumCdcJob['cdcDetail']): DebeziumCdcDetailRow[] {
  if (!detail) return [];
  if (Array.isArray(detail)) return detail as DebeziumCdcDetailRow[];
  return [detail as DebeziumCdcDetailRow];
}

function cdcStatusLabel(status?: string) {
  switch ((status ?? '').toLowerCase()) {
    case 'enabled':
      return '已开启';
    case 'partial':
      return '部分开启';
    case 'disabled':
      return '未开启';
    case 'error':
      return '检测异常';
    default:
      return '未检测';
  }
}

export function UninstallCdcJobModal({
  deployments,
  disabled,
  job,
  onClose,
  onConnectorChange,
  onSubmit,
  selectedConnectorId,
}: {
  deployments: Array<DebeziumCdcJobDeployment & { connectorId: number }>;
  disabled?: boolean;
  job: DebeziumCdcJob | null;
  onClose: () => void;
  onConnectorChange: (value: string) => void;
  onSubmit: () => void;
  selectedConnectorId: string;
}) {
  const selectedDeployment = deployments.find((deployment) => String(deployment.connectorId) === selectedConnectorId);

  return (
    <Modal
      disabled={disabled}
      onOpenChange={(open) => { if (!open) onClose(); }}
      onSubmit={onSubmit}
      open={Boolean(job)}
      submitDisabled={disabled || !selectedConnectorId}
      submitLabel="卸载"
      title={`卸载部署作业${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      <div className="grid gap-4">
        <SelectField
          label="要卸载的部署目标"
          value={selectedConnectorId}
          onValueChange={onConnectorChange}
          required
          options={deployments.map((deployment) => ({
            label: `${deployment.connectorName ?? deployment.connectUrl ?? '未知服务'} · ${deploymentStatusLabel(deployment.deploymentStatus)}`,
            value: String(deployment.connectorId),
          }))}
        />
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold leading-5 text-red-800">
          卸载会删除所选 Debezium Connect 服务上的远端 connector「{selectedDeployment?.remoteName ?? job?.jobName ?? ''}」，不会删除 RayFlow 内的部署作业。
        </div>
      </div>
    </Modal>
  );
}

export function RemoteConnectorsModal({
  actionDisabled,
  connector,
  connectorRows,
  data,
  detailTab,
  error,
  failedDeploymentCount,
  jobKeyword,
  jobPage,
  jobPageCount,
  jobPageSize,
  jobStatusFilter,
  jobRows,
  jobsLoading,
  jobSortField,
  jobSortOrder,
  jobTotal,
  deploymentStatusFilter,
  loading,
  onAction,
  onClose,
  onCreateJob,
  onDeleteJob,
  onDeployJob,
  onDetailTabChange,
  onEditJob,
  onJobCdcCheck,
  onJobKeywordChange,
  onJobPageChange,
  onJobPageSizeChange,
  onJobStatusFilterChange,
  onJobSortChange,
  onDeploymentStatusFilterChange,
  onJobStatusSync,
  onRefresh,
  onRefreshJobs,
  onRestartTask,
  onSyncAllJobs,
  onSyncAllJobSourceCdc,
  onUninstallJob,
  onViewCdcDetail,
  onViewDeploymentJob,
  saving,
}: {
  actionDisabled?: boolean;
  connector: DebeziumConnector | null;
  connectorRows: DebeziumConnector[];
  data: DebeziumRemoteConnector[];
  detailTab: 'remote' | 'jobs';
  error: unknown;
  failedDeploymentCount: number;
  jobKeyword: string;
  jobPage: number;
  jobPageCount: number;
  jobPageSize: number;
  jobStatusFilter: DebeziumJobStatusFilter;
  jobRows: DebeziumCdcJob[];
  jobsLoading?: boolean;
  jobSortField: DebeziumJobSortField;
  jobSortOrder: SortOrder;
  jobTotal: number;
  deploymentStatusFilter: DebeziumDeploymentStatusFilter;
  loading?: boolean;
  onAction: (action: 'pause' | 'resume' | 'restart' | 'delete', name?: string) => void;
  onClose: () => void;
  onCreateJob: () => void;
  onDeleteJob: (job: DebeziumCdcJob) => void;
  onDeployJob: (job: DebeziumCdcJob) => void;
  onDetailTabChange: (tab: 'remote' | 'jobs') => void;
  onEditJob: (job: DebeziumCdcJob) => void;
  onJobCdcCheck: (job: DebeziumCdcJob) => void;
  onJobKeywordChange: (value: string) => void;
  onJobPageChange: (page: number) => void;
  onJobPageSizeChange: (size: number) => void;
  onJobStatusFilterChange: (value: DebeziumJobStatusFilter) => void;
  onJobSortChange: (field: DebeziumJobSortField) => void;
  onDeploymentStatusFilterChange: (value: DebeziumDeploymentStatusFilter) => void;
  onJobStatusSync: (job: DebeziumCdcJob) => void;
  onRefresh: () => void;
  onRefreshJobs: () => void;
  onRestartTask: (name: string | undefined, taskId: number | undefined) => void;
  onSyncAllJobs: () => void;
  onSyncAllJobSourceCdc: () => void;
  onUninstallJob: (job: DebeziumCdcJob) => void;
  onViewCdcDetail: (job: DebeziumCdcJob) => void;
  onViewDeploymentJob: (job: DebeziumCdcJob) => void;
  saving: boolean;
}) {
  const runningCount = data.filter((item) => item.state === 'RUNNING').length;
  const failedCount = data.filter((item) => item.state === 'FAILED' || (item.tasks ?? []).some((task) => task.state === 'FAILED')).length;
  const refreshing = loading || jobsLoading;

  return (
    <Modal
      bodyClassName="p-0"
      headerClassName="items-center px-4 py-2.5 sm:px-4"
      onOpenChange={(open) => { if (!open) onClose(); }}
      open={Boolean(connector)}
      showSubmit={false}
      size="fullscreen"
      title={connector?.connectorName ?? 'Debezium Connect 任务'}
    >
      <div className="grid min-h-0 h-full grid-rows-[auto_minmax(0,1fr)]">
        <div className="flex h-10 items-center justify-between gap-3 border-b border-border-subtle bg-slate-50 px-4">
          <Tooltip asChild content={connector?.connectUrl}><div className="min-w-0 truncate text-xs font-bold text-slate-500">{connector?.connectUrl ?? '-'}</div></Tooltip>
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
              <DebeziumCompactTabButton active={detailTab === 'remote'} icon={<ListTree className="h-3.5 w-3.5" />} label={`远端任务 ${runningCount}/${data.length}`} onClick={() => onDetailTabChange('remote')} />
              <DebeziumCompactTabButton active={detailTab === 'jobs'} icon={<Rocket className="h-3.5 w-3.5" />} label={`部署作业 ${jobTotal}`} onClick={() => onDetailTabChange('jobs')} />
            </div>
            <Button
              size="sm"
              className="h-7"
              onClick={() => {
                onRefresh();
                onRefreshJobs();
              }}
              disabled={Boolean(refreshing)}
            >
              <RefreshCw className={`mr-1 h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              刷新
            </Button>
          </div>
        </div>
        <div className="min-h-0 overflow-auto p-3">
          {detailTab === 'jobs' ? (
            <DebeziumDeploymentJobsPanel
              connector={connector}
              connectorRows={connectorRows}
              failedDeploymentCount={failedDeploymentCount}
              jobKeyword={jobKeyword}
              jobPage={jobPage}
              jobPageCount={jobPageCount}
              jobPageSize={jobPageSize}
              jobStatusFilter={jobStatusFilter}
              jobSortField={jobSortField}
              jobSortOrder={jobSortOrder}
              jobTotal={jobTotal}
              deploymentStatusFilter={deploymentStatusFilter}
              jobs={jobRows}
              onCreateJob={onCreateJob}
              onDeleteJob={onDeleteJob}
              onDeployJob={onDeployJob}
              onEditJob={onEditJob}
              onJobCdcCheck={onJobCdcCheck}
              onJobKeywordChange={onJobKeywordChange}
              onJobPageChange={onJobPageChange}
              onJobPageSizeChange={onJobPageSizeChange}
              onJobStatusFilterChange={onJobStatusFilterChange}
              onJobSortChange={onJobSortChange}
              onDeploymentStatusFilterChange={onDeploymentStatusFilterChange}
              onJobStatusSync={onJobStatusSync}
              onSyncAllJobs={onSyncAllJobs}
              onSyncAllJobSourceCdc={onSyncAllJobSourceCdc}
              onUninstallJob={onUninstallJob}
              onViewCdcDetail={onViewCdcDetail}
              onViewDeploymentJob={onViewDeploymentJob}
              saving={saving}
            />
          ) : (
            <>
              {!loading && !error ? (
                <div className="mb-3 flex flex-wrap gap-2 text-xs font-bold">
                  <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-slate-600">总数 {data.length}</span>
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700">运行 {runningCount}</span>
                  {failedCount ? <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-red-700">异常 {failedCount}</span> : null}
                </div>
              ) : null}
              {loading ? <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">正在读取 Debezium Connect 任务...</div> : null}
              {!loading && error ? <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">{getErrorMessage(error, '读取 Debezium Connect 任务失败')}</div> : null}
              {!loading && !error && !data.length ? <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">该 Debezium Connect 当前没有 connector 任务。</div> : null}
              {!loading && !error && data.length ? (
                <div className="grid gap-2">
                  {data.map((item) => {
                    return (
                      <RemoteConnectorCard
                        key={item.name ?? item.connectorClass}
                        actionDisabled={actionDisabled}
                        associatedJobName={item.associatedJobName}
                        item={item}
                        onAction={onAction}
                        onRestartTask={onRestartTask}
                      />
                    );
                  })}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

function RemoteConnectorCard({
  actionDisabled,
  associatedJobName,
  item,
  onAction,
  onRestartTask,
}: {
  actionDisabled?: boolean;
  associatedJobName?: string;
  item: DebeziumRemoteConnector;
  onAction: (action: 'pause' | 'resume' | 'restart' | 'delete', name?: string) => void;
  onRestartTask: (name: string | undefined, taskId: number | undefined) => void;
}) {
  return (
    <div className="rounded-lg border border-border-subtle bg-white p-3 shadow-sm">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <Tooltip asChild content={item.name}><div className="truncate text-sm font-bold text-slate-900">{item.name ?? '-'}</div></Tooltip>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <RemoteStateBadge state={item.state} />
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">{remoteConnectorTypeLabel(item.type)}</span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">{connectorClassDisplayName(item.connectorClass)}</span>
          </div>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {item.state === 'PAUSED' ? (
            <ResourceActionButton disabled={actionDisabled || !item.name} label="恢复" onClick={() => onAction('resume', item.name)}><Play className="h-3.5 w-3.5" /></ResourceActionButton>
          ) : (
            <ResourceActionButton disabled={actionDisabled || !item.name} label="暂停" onClick={() => onAction('pause', item.name)}><Pause className="h-3.5 w-3.5" /></ResourceActionButton>
          )}
          <ResourceActionButton disabled={actionDisabled || !item.name} label="重启" onClick={() => onAction('restart', item.name)}><RotateCcw className="h-3.5 w-3.5" /></ResourceActionButton>
          <ResourceActionButton disabled={actionDisabled || !item.name} tone="danger" label="卸载" onClick={() => onAction('delete', item.name)}><Trash2 className="h-3.5 w-3.5" /></ResourceActionButton>
        </div>
      </div>
      <div className="mt-2 grid gap-2 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">关联作业</div>
          <div className="mt-1">
            <AssociatedJobBadge jobName={associatedJobName} />
          </div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Worker</div>
          <div className="mt-1 break-all font-mono text-xs font-semibold text-slate-600">{item.workerId ?? '-'}</div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Tasks</div>
          <div className="mt-1">
            <TaskSummary connectorName={item.name} disabled={actionDisabled} onRestartTask={onRestartTask} tasks={item.tasks ?? []} />
          </div>
        </div>
      </div>
    </div>
  );
}

function TaskSummary({
  connectorName,
  disabled,
  onRestartTask,
  tasks,
}: {
  connectorName?: string;
  disabled?: boolean;
  onRestartTask: (name: string | undefined, taskId: number | undefined) => void;
  tasks: DebeziumRemoteConnectorTask[];
}) {
  if (!tasks.length) {
    return <span className="text-xs font-semibold text-slate-400">无 task 明细</span>;
  }
  const running = tasks.filter((task) => task.state === 'RUNNING').length;
  const failedTasks = tasks.filter((task) => task.state === 'FAILED' || task.trace);
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">{running}/{tasks.length} 运行中</span>
        {failedTasks.length ? <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">{failedTasks.length} 失败</span> : null}
      </div>
      {failedTasks.length ? failedTasks.map((task) => (
        <details key={task.id ?? `${task.workerId}-${task.state}`} className="rounded border border-red-100 bg-red-50 px-2 py-1 text-xs text-red-700">
          <summary className="cursor-pointer font-bold">task {task.id ?? '-'} 异常详情</summary>
          <button
            type="button"
            disabled={disabled || task.id === undefined}
            onClick={() => onRestartTask(connectorName, task.id)}
            className="mt-2 rounded border border-red-200 bg-white px-2 py-1 text-xs font-bold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
          >
            重启 task
          </button>
          <div className="mt-1 break-all text-red-500">{task.workerId ?? '-'}</div>
          {task.trace ? <div className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap">{task.trace}</div> : null}
        </details>
      )) : null}
    </div>
  );
}

function RemoteStateBadge({ state }: { state?: string }) {
  const normalized = (state ?? '').toUpperCase();
  const className = normalized === 'RUNNING'
    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
    : normalized === 'FAILED'
      ? 'border-red-200 bg-red-50 text-red-700'
      : 'border-slate-200 bg-slate-50 text-slate-600';
  return <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${className}`}>{remoteStateLabel(state)}</span>;
}

function remoteStateLabel(state?: string) {
  switch ((state ?? '').toUpperCase()) {
    case 'RUNNING':
      return '运行中';
    case 'FAILED':
      return '失败';
    case 'PAUSED':
      return '已暂停';
    case 'UNASSIGNED':
      return '未分配';
    case 'DESTROYED':
      return '已销毁';
    case 'RESTARTING':
      return '重启中';
    default:
      return state || '-';
  }
}

function remoteConnectorTypeLabel(type?: string) {
  switch ((type ?? '').toLowerCase()) {
    case 'source':
      return '源端';
    case 'sink':
      return '目标端';
    default:
      return type || '-';
  }
}

function deploymentStatusLabel(status?: string) {
  switch ((status ?? '').toUpperCase()) {
    case 'DEPLOYED':
      return '已部署';
    case 'FAILED':
      return '部署失败';
    case 'UNINSTALLED':
      return '已卸载';
    case 'DRAFT':
      return '未部署';
    default:
      return status || '未知';
  }
}

export function remoteActionLabel(action: 'pause' | 'resume' | 'restart' | 'delete') {
  switch (action) {
    case 'pause':
      return '暂停';
    case 'resume':
      return '恢复';
    case 'restart':
      return '重启';
    case 'delete':
      return '卸载';
    default:
      return '操作';
  }
}

export function connectorClassDisplayName(connectorClass?: string) {
  const option = debeziumConnectorTypeOptions.find((item) => item.connectorClass && item.connectorClass === connectorClass);
  if (option) {
    return option.label;
  }
  if (!connectorClass) {
    return '-';
  }
  const normalized = connectorClass.toLowerCase();
  if (normalized.includes('mysql')) return 'MySQL';
  if (normalized.includes('sqlserver')) return 'SQL Server';
  if (normalized.includes('postgres')) return 'PostgreSQL';
  if (normalized.includes('oracle')) return 'Oracle';
  if (normalized.includes('mongodb') || normalized.includes('mongo')) return 'MongoDB';
  return '自定义';
}
