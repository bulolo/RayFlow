'use client';

import { Tooltip } from '@/components/ui';
import { useState } from 'react';
import { Info, RefreshCw } from 'lucide-react';
import { type StarRocksObjectDefinitionResponse } from '@/shared/api';
import { Button } from '@/components/ui';
import { extractStarRocksObjectComment, objectTypeLabel, stringifyPartitionValue } from '@/features/resource-center/lib/starrocks-browser-utils';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { toast } from '@/lib/toast';

export function StarRocksRefreshHistoryPanel({
  columns,
  disabled,
  error,
  loaded,
  onRefresh,
  rows,
}: {
  columns: string[];
  disabled: boolean;
  error: unknown;
  loaded: boolean;
  onRefresh: () => void;
  rows: Array<Record<string, unknown>>;
}) {
  const durations = rows
    .map((row) => ({
      durationMs: getRefreshDurationMs(row),
      state: stringifyPartitionValue(row.STATE ?? row.state),
      time: stringifyPartitionValue(row.CREATE_TIME ?? row.create_time),
    }))
    .filter((item) => item.durationMs > 0)
    .slice(0, 20)
    .reverse();
  const maxDuration = Math.max(...durations.map((item) => item.durationMs), 0);
  const latestDuration = durations.at(-1)?.durationMs ?? 0;
  const avgDuration = durations.length
    ? durations.reduce((total, item) => total + item.durationMs, 0) / durations.length
    : 0;
  const successCount = rows.filter((row) => stringifyPartitionValue(row.STATE ?? row.state).toUpperCase() === 'SUCCESS').length;
  const failedCount = rows.filter((row) => stringifyPartitionValue(row.STATE ?? row.state).toUpperCase() === 'FAILED').length;

  return (
    <div className="grid min-h-[520px] w-full grid-rows-[auto_auto_minmax(0,1fr)] gap-3">
      <div className="flex h-10 items-center justify-between gap-3 rounded-lg border border-border-subtle bg-slate-50 px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-xs font-bold text-slate-800">物化视图刷新历史</span>
          <span className="truncate text-[11px] font-semibold text-slate-500">
            information_schema.task_runs · 最近 20 条
          </span>
        </div>
        <Button size="sm" className="h-7" variant="primary" disabled={disabled} onClick={onRefresh}>
          <RefreshCw className={`h-3.5 w-3.5 ${disabled ? 'animate-spin' : ''}`} />
          {disabled ? '读取中...' : loaded ? '重新读取' : '读取历史'}
        </Button>
      </div>
      {error ? (
        <div className="rounded-lg border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
          刷新历史读取失败：{getErrorMessage(error, '请检查 StarRocks information_schema 权限')}
        </div>
      ) : null}
      <div className="grid gap-3 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-1">
          <RefreshMetricCard label="最近耗时" value={formatDuration(latestDuration)} />
          <RefreshMetricCard label="平均耗时" value={formatDuration(avgDuration)} />
          <RefreshMetricCard label="成功 / 失败" value={`${successCount} / ${failedCount}`} />
        </div>
        <div className="rounded-lg border border-border-subtle bg-white p-3 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-black text-slate-800">耗时趋势</div>
              <div className="mt-0.5 text-xs font-semibold text-slate-500">最近 {durations.length} 次有起止时间的刷新记录。</div>
            </div>
            <span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-500">越高越慢</span>
          </div>
          {durations.length ? (
            <RefreshDurationChart durations={durations} maxDuration={maxDuration} />
          ) : (
            <div className="mt-4 flex h-32 items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 text-center text-xs font-semibold text-slate-400">
              {rows.length ? '刷新记录缺少有效起止时间，无法计算耗时。' : '暂无刷新记录，无法展示耗时趋势。'}
            </div>
          )}
        </div>
      </div>
      {rows.length ? (
        <RefreshHistoryTable columns={columns} rows={rows} />
      ) : (
        <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
          {disabled ? '正在读取刷新历史...' : loaded ? '暂无刷新历史' : '点击「读取历史」后再查询最近 20 条刷新记录'}
        </div>
      )}
    </div>
  );
}

function RefreshHistoryTable({ columns, rows }: { columns: string[]; rows: Array<Record<string, unknown>> }) {
  const [expandedCell, setExpandedCell] = useState('');
  const resolvedColumns = sortRefreshHistoryColumns(columns.length ? columns : Object.keys(rows[0] ?? {}));
  const longColumns = new Set(['ERROR_MESSAGE', 'EXTRA_MESSAGE', 'PROPERTIES']);
  const tableWidth = `${resolvedColumns.reduce((total, column) => total + getRefreshHistoryColumnWidth(column), 0)}rem`;

  return (
    <div className="w-full overflow-auto rounded-xl border border-border-subtle">
      <table className="table-fixed text-left text-xs" style={{ width: tableWidth }}>
        <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
          <tr>
            {resolvedColumns.map((column) => (
              <th
                key={column}
                className="px-3 py-2 font-bold"
                style={{ width: `${getRefreshHistoryColumnWidth(column)}rem` }}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle bg-white">
          {rows.map((row, index) => (
            <tr key={index} className="align-top">
              {resolvedColumns.map((column) => {
                const value = formatHistoryCell(row[column]);
                const isLong = longColumns.has(column);
                const isTime = column === 'CREATE_TIME' || column === 'FINISH_TIME';
                const cellKey = `${index}:${column}`;
                const expanded = expandedCell === cellKey;
                return (
                  <td key={column} className="px-3 py-2 font-medium text-slate-700">
                    {isLong ? (
                      <div className="group relative">
                        {expanded ? (
                          <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md bg-slate-50 p-2 font-mono text-[11px] leading-4 text-slate-700">
                            {value}
                          </pre>
                        ) : (
                          <Tooltip asChild content={value}><div className="truncate rounded-md bg-slate-50 px-2 py-1.5 font-mono text-[11px] leading-4 text-slate-600">
                            {value}
                          </div></Tooltip>
                        )}
                        {value !== '-' ? (
                          <div className="mt-1 flex items-center gap-2">
                            <button
                              type="button"
                              className="text-[11px] font-bold text-primary opacity-80 hover:opacity-100"
                              onClick={() => setExpandedCell(expanded ? '' : cellKey)}
                            >
                              {expanded ? '收起' : '展开'}
                            </button>
                            <button
                              type="button"
                              className="text-[11px] font-bold text-slate-500 opacity-80 hover:opacity-100"
                              onClick={() => void navigator.clipboard.writeText(value)}
                            >
                              复制
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <Tooltip asChild content={value}><div className={isTime ? 'whitespace-nowrap' : 'truncate'}>{formatHistoryDisplayValue(column, value)}</div></Tooltip>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function sortRefreshHistoryColumns(columns: string[]) {
  const priority = [
    'QUERY_ID',
    'TASK_NAME',
    'CREATE_TIME',
    'FINISH_TIME',
    'STATE',
    'PROGRESS',
    'EXTRA_MESSAGE',
    'PROPERTIES',
    'ERROR_CODE',
    'ERROR_MESSAGE',
  ];
  const priorityIndex = new Map(priority.map((column, index) => [column, index]));
  return [...columns].sort((left, right) => {
    const leftIndex = priorityIndex.get(left) ?? Number.MAX_SAFE_INTEGER;
    const rightIndex = priorityIndex.get(right) ?? Number.MAX_SAFE_INTEGER;
    if (leftIndex !== rightIndex) return leftIndex - rightIndex;
    return left.localeCompare(right);
  });
}

function getRefreshHistoryColumnWidth(column: string) {
  if (column === 'STATE') return 7;
  if (column === 'PROGRESS') return 7;
  if (column === 'ERROR_CODE') return 8;
  if (column === 'CREATE_TIME' || column === 'FINISH_TIME') return 18;
  if (column === 'QUERY_ID') return 20;
  if (column === 'TASK_NAME') return 10;
  if (column === 'ERROR_MESSAGE') return 22;
  if (column === 'EXTRA_MESSAGE') return 24;
  if (column === 'PROPERTIES') return 18;
  return 10;
}

function formatHistoryDisplayValue(column: string, value: string) {
  if (column === 'CREATE_TIME' || column === 'FINISH_TIME') {
    return formatHistoryTime(value);
  }
  return value;
}

function formatHistoryTime(value: string) {
  if (!value || value === '-') return value;
  const timestamp = parseTimeValue(value);
  if (!timestamp) return value;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
  return `${new Date(timestamp).toLocaleString('zh-CN', {
    hour12: false,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    year: 'numeric',
  })} ${timezone}`;
}

function formatHistoryCell(value: unknown) {
  const text = stringifyPartitionValue(value);
  if (!text) return '-';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

function RefreshDurationChart({
  durations,
  maxDuration,
}: {
  durations: Array<{ durationMs: number; state: string; time: string }>;
  maxDuration: number;
}) {
  const width = 720;
  const height = 160;
  const chartTop = 16;
  const chartBottom = 34;
  const chartHeight = height - chartTop - chartBottom;
  const barGap = 6;
  const barWidth = Math.max((width - barGap * (durations.length + 1)) / durations.length, 8);

  return (
    <div className="mt-4 overflow-x-auto rounded-lg border border-slate-100 bg-slate-50/70 p-3">
      <svg
        className="block min-w-[720px]"
        height={height}
        role="img"
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
      >
        <title>物化视图刷新耗时趋势</title>
        <line x1="0" x2={width} y1={height - chartBottom} y2={height - chartBottom} stroke="#cbd5e1" strokeWidth="1" />
        {durations.map((item, index) => {
          const x = barGap + index * (barWidth + barGap);
          const barHeight = maxDuration > 0 ? Math.max((item.durationMs / maxDuration) * chartHeight, 6) : 6;
          const y = height - chartBottom - barHeight;
          const failed = item.state.toUpperCase() === 'FAILED';
          return (
            <g key={`${item.time}-${index}`}>
              <title>{`${item.time || '未知时间'} / ${formatDuration(item.durationMs)} / ${item.state || '-'}`}</title>
              <rect
                fill={failed ? '#fb7185' : '#0ea5e9'}
                height={barHeight}
                rx="5"
                width={barWidth}
                x={x}
                y={y}
              />
              <text
                fill="#64748b"
                fontSize="10"
                fontWeight="700"
                textAnchor="middle"
                x={x + barWidth / 2}
                y={height - 12}
              >
                {formatDuration(item.durationMs)}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

function RefreshMetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border-subtle bg-white px-3 py-2 shadow-sm">
      <div className="text-[10px] font-black uppercase tracking-widest text-slate-400">{label}</div>
      <div className="mt-1 text-sm font-black text-slate-950">{value}</div>
    </div>
  );
}

function getRefreshDurationMs(row: Record<string, unknown>) {
  const start = parseTimeValue(row.CREATE_TIME ?? row.create_time);
  const end = parseTimeValue(row.FINISH_TIME ?? row.finish_time);
  if (!start || !end || end < start) return 0;
  return end - start;
}

function parseTimeValue(value: unknown) {
  const text = stringifyPartitionValue(value);
  if (!text) return 0;
  const dateTimeMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?/);
  if (dateTimeMatch) {
    const [, year, month, day, hour, minute, second, fraction = '0'] = dateTimeMatch;
    const millisecond = Number(fraction.padEnd(3, '0').slice(0, 3));
    return new Date(
      Number(year),
      Number(month) - 1,
      Number(day),
      Number(hour),
      Number(minute),
      Number(second),
      millisecond,
    ).getTime();
  }
  const time = new Date(text).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function formatDuration(durationMs: number) {
  if (!durationMs || durationMs < 0) return '-';
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  const seconds = durationMs / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainSeconds = Math.round(seconds % 60);
  return `${minutes}m ${remainSeconds}s`;
}

export function StarRocksDefinitionPanel({ definition, isPaimonCatalog = false }: { definition?: StarRocksObjectDefinitionResponse; isPaimonCatalog?: boolean }) {
  if (!definition) {
    return <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">暂无对象定义信息</div>;
  }
  const createSql = definition.createSql ?? '';
  const objectComment = extractStarRocksObjectComment(createSql);

  async function copySql() {
    try {
      await navigator.clipboard.writeText(createSql);
      toast.success('定义 SQL 已复制');
    } catch {
      toast.error('复制失败，请手动复制');
    }
  }

  return (
    <div className="space-y-3">
      {isPaimonCatalog ? <StarRocksPaimonDefinitionNotice /> : null}
      <div className="grid min-w-0 gap-2 rounded-lg border border-border-subtle bg-white p-3 text-xs shadow-sm md:grid-cols-4">
        <StarRocksDefinitionInfoItem label="Database" value={definition.databaseName ?? '-'} />
        <StarRocksDefinitionInfoItem label="对象名" value={definition.objectName ?? '-'} />
        <StarRocksDefinitionInfoItem label="类型" value={objectTypeLabel(definition.objectType)} />
        <StarRocksDefinitionInfoItem label="COMMENT" value={objectComment || '-'} />
      </div>
      <div className="rounded-lg border border-border-subtle bg-slate-950 shadow-sm">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-400">CREATE SQL</div>
          <Button size="sm" variant="ghost" className="h-7 text-slate-200 hover:bg-white/10 hover:text-white" onClick={copySql}>
            复制 SQL
          </Button>
        </div>
        <pre className="max-h-[520px] overflow-auto p-4 text-xs leading-5 text-slate-100">
          <code>{createSql || '-- 暂无 DDL'}</code>
        </pre>
      </div>
    </div>
  );
}

export function StarRocksPaimonDefinitionNotice() {
  return (
    <div role="note" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
      <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
      <p>
        这是 StarRocks Paimon Catalog 返回的定义。StarRocks 的 CREATE TABLE 输出可能不包含 Paimon 主键；不能据此判断 Paimon 表没有主键。
        请在 Flink/Paimon Catalog 执行 <code className="rounded bg-amber-100 px-1">SHOW CREATE TABLE `default`.`表名`;</code> 核实。
      </p>
    </div>
  );
}

function StarRocksDefinitionInfoItem({ className, label, value }: { className?: string; label: string; value: string }) {
  return (
    <div className={cn('min-w-0 rounded-md border border-slate-100 bg-slate-50/70 px-3 py-2', className)}>
      <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</div>
      <Tooltip asChild content={value}><div className="mt-1 min-w-0 break-words font-semibold leading-5 text-slate-800">{value}</div></Tooltip>
    </div>
  );
}
