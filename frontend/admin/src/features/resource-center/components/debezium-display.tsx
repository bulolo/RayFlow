'use client';

import { Badge, Tooltip } from '@/components/ui';
import { parseJsonObject } from '@/features/resource-center/lib/resource-center-forms';
import type { DebeziumCdcJobDeployment } from '@/features/resource-center/types/debezium-connectors';
import { Activity, CheckCircle2, Database, Search, XCircle } from 'lucide-react';
import Image from 'next/image';
import { type ReactNode } from 'react';

export function DebeziumCompactTabButton({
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

export function SearchInput({
  onChange,
  placeholder,
  value,
}: {
  onChange: (value: string) => void;
  placeholder: string;
  value: string;
}) {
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

export function DebeziumJobMenuButton({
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

export type TopicConfigItem = {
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
    {
      label: 'cleanup',
      formatter: (value: string) => value,
      keys: ['topic.creation.default.cleanup.policy', 'cleanup.policy'],
    },
    {
      label: 'retention',
      formatter: formatDurationMs,
      keys: ['topic.creation.default.retention.ms', 'retention.ms'],
    },
    {
      label: 'bytes',
      formatter: formatBytes,
      keys: ['topic.creation.default.retention.bytes', 'retention.bytes'],
    },
    {
      label: 'partitions',
      formatter: (value: string) => value,
      keys: ['topic.creation.default.partitions', 'num.partitions'],
    },
    {
      label: 'replicas',
      formatter: (value: string) => value,
      keys: ['topic.creation.default.replication.factor', 'replication.factor'],
    },
    {
      label: 'segment',
      formatter: formatDurationMs,
      keys: ['topic.creation.default.segment.ms', 'segment.ms'],
    },
    {
      label: 'delete.retention',
      formatter: formatDurationMs,
      keys: ['topic.creation.default.delete.retention.ms', 'delete.retention.ms'],
    },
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

export function SourceTargetSummary({ config }: { config?: string }) {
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

export function TopicConfigSummary({ config }: { config?: string }) {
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
        <Tooltip
          asChild
          content={items
            .slice(2)
            .map((item) => `${item.key}: ${item.value}`)
            .join('\n')}
        >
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

export function ConnectorLogo({ connectorClass }: { connectorClass?: string }) {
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

export function DebeziumJobStatusBadge({ status }: { status?: string }) {
  const normalized = (status ?? '').toUpperCase();
  if (normalized === 'ACTIVE') {
    return (
      <span>
        <Badge tone="success" className="font-semibold">
          启用
        </Badge>
      </span>
    );
  }
  if (normalized === 'INACTIVE') {
    return (
      <span>
        <Badge tone="neutral" className="font-semibold">
          停用
        </Badge>
      </span>
    );
  }
  return (
    <span>
      <Badge tone="warning" className="font-semibold">
        {status || '未知'}
      </Badge>
    </span>
  );
}

export function CdcStatusBadge({ status }: { status?: string }) {
  const normalized = (status ?? '').toLowerCase();
  const meta =
    normalized === 'enabled'
      ? {
          label: '已开启',
          className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
          icon: <CheckCircle2 className="h-3 w-3" />,
        }
      : normalized === 'partial'
        ? {
            label: '部分开启',
            className: 'border-amber-200 bg-amber-50 text-amber-700',
            icon: <Activity className="h-3 w-3" />,
          }
        : normalized === 'disabled'
          ? {
              label: '未开启',
              className: 'border-red-200 bg-red-50 text-red-700',
              icon: <XCircle className="h-3 w-3" />,
            }
          : normalized === 'error'
            ? {
                label: '检测异常',
                className: 'border-slate-200 bg-slate-50 text-slate-600',
                icon: <XCircle className="h-3 w-3" />,
              }
            : {
                label: '未检测',
                className: 'border-slate-200 bg-white text-slate-400',
                icon: <Activity className="h-3 w-3" />,
              };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${meta.className}`}
    >
      {meta.icon}
      {meta.label}
    </span>
  );
}

export function DeploymentSummary({ deployments }: { deployments: DebeziumCdcJobDeployment[] }) {
  if (!deployments.length) {
    return <span className="text-xs font-semibold text-slate-400">未部署</span>;
  }
  const statusGroups = new Map<string, { status?: string; count: number }>();
  for (const deployment of deployments) {
    const label = deploymentStatusLabel(deployment.deploymentStatus);
    const current = statusGroups.get(label);
    statusGroups.set(label, { status: deployment.deploymentStatus, count: (current?.count ?? 0) + 1 });
  }
  const deploymentDetails = deployments
    .map((deployment) => `${deployment.connectorName ?? deployment.connectUrl ?? '未知服务'}：${deploymentStatusLabel(deployment.deploymentStatus)}`)
    .join('\n');
  return (
    <div className="flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap">
      {[...statusGroups.entries()].map(([label, group]) => (
        <Tooltip key={label} asChild content={deploymentDetails}>
          <span className="inline-flex shrink-0 items-center gap-1">
            <DeploymentStatusBadge status={group.status} />
            {group.count > 1 ? <span className="text-[10px] font-bold text-slate-500">×{group.count}</span> : null}
          </span>
        </Tooltip>
      ))}
    </div>
  );
}

export function DeploymentStatusBadge({ status }: { status?: string }) {
  const normalized = (status ?? '').toUpperCase();
  const className =
    normalized === 'DEPLOYED'
      ? 'border-blue-200 bg-blue-50 text-blue-700'
      : normalized === 'FAILED'
        ? 'border-red-200 bg-red-50 text-red-700'
        : normalized === 'UNINSTALLED'
          ? 'border-slate-200 bg-slate-50 text-slate-600'
          : 'border-amber-200 bg-amber-50 text-amber-700';
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${className}`}>
      {deploymentStatusLabel(status)}
    </span>
  );
}

export function InfoTile({ label, value }: { label: string; value?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
      <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 break-all text-xs font-semibold text-slate-600">{value || '-'}</div>
    </div>
  );
}

export function AssociatedJobBadge({ jobName }: { jobName?: string }) {
  if (!jobName) {
    return (
      <span className="inline-flex w-fit rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-500">
        外部任务
      </span>
    );
  }
  return (
    <span className="min-w-0">
      <span className="inline-flex max-w-full rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-bold text-blue-700">
        <span className="truncate">{jobName}</span>
      </span>
    </span>
  );
}

export function cdcStatusLabel(status?: string) {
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

export function deploymentStatusLabel(status?: string) {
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
  const option = debeziumConnectorTypeOptions.find(
    (item) => item.connectorClass && item.connectorClass === connectorClass,
  );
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

export const debeziumConnectorTypeOptions = [
  { label: 'MySQL', value: 'mysql', connectorClass: 'io.debezium.connector.mysql.MySqlConnector' },
  {
    label: 'SQL Server',
    value: 'sqlserver',
    connectorClass: 'io.debezium.connector.sqlserver.SqlServerConnector',
  },
  {
    label: 'PostgreSQL',
    value: 'postgresql',
    connectorClass: 'io.debezium.connector.postgresql.PostgresConnector',
  },
  { label: 'Oracle', value: 'oracle', connectorClass: 'io.debezium.connector.oracle.OracleConnector' },
  { label: 'MongoDB', value: 'mongodb', connectorClass: 'io.debezium.connector.mongodb.MongoDbConnector' },
  { label: '自定义', value: 'custom', connectorClass: '' },
];

export function RemoteStateBadge({ state }: { state?: string }) {
  const normalized = (state ?? '').toUpperCase();
  const className =
    normalized === 'RUNNING'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : normalized === 'FAILED'
        ? 'border-red-200 bg-red-50 text-red-700'
        : 'border-slate-200 bg-slate-50 text-slate-600';
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-bold ${className}`}>
      {remoteStateLabel(state)}
    </span>
  );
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
