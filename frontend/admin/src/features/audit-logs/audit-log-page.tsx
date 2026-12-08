'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ClipboardList, RefreshCw } from 'lucide-react';
import { Badge, Button, Modal, Tooltip } from '@/components/ui';
import { TableEmpty, TablePagination, TableShell, TableToolbar } from '@/components/data-display/table-shell';
import { getAuditLog, getAuditLogSettings, listAuditLogs } from '@/shared/api';
import { useTenantStore } from '@/stores/tenant-store';
import { formatBackendUtcDateTime } from '@/lib/date';
import { getErrorMessage } from '@/lib/error-message';

const OUTCOME_FILTERS = [
  { value: '', label: '全部结果' },
  { value: 'SUCCESS', label: '成功' },
  { value: 'FAILED', label: '失败' },
] as const;

export function AuditLogPage() {
  const tenant = useTenantStore((state) => state.selectedTenantSlug);
  const [keyword, setKeyword] = useState('');
  const [outcome, setOutcome] = useState<typeof OUTCOME_FILTERS[number]['value']>('');
  const [actor, setActor] = useState('');
  const [resourceType, setResourceType] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [timeZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [selectedRecordId, setSelectedRecordId] = useState<number | null>(null);
  const settingsQuery = useQuery({ queryKey: ['audit-log-settings', tenant], queryFn: getAuditLogSettings, enabled: Boolean(tenant) });
  const logsQuery = useQuery({
    queryKey: ['audit-logs', tenant, page, pageSize, keyword, outcome, actor, resourceType, fromDate, toDate, timeZone],
    queryFn: () => listAuditLogs({
      page, size: pageSize, keyword: keyword || undefined, outcome: outcome || undefined,
      actor: actor || undefined, resourceType: resourceType || undefined,
      fromDate: fromDate || undefined, toDate: toDate || undefined,
      timeZone,
    }),
    enabled: Boolean(settingsQuery.data?.enabled),
    refetchOnWindowFocus: false,
  });
  const detailQuery = useQuery({
    queryKey: ['audit-log-detail', tenant, selectedRecordId],
    queryFn: () => getAuditLog(selectedRecordId!),
    enabled: selectedRecordId !== null,
  });
  const records = logsQuery.data?.list ?? [];
  const total = logsQuery.data?.pagination?.total ?? records.length;
  const pageCount = Math.max(1, logsQuery.data?.pagination?.pages ?? Math.ceil(total / pageSize));

  return <main className="flex h-[calc(100vh-4rem)] min-h-0 flex-col gap-5 overflow-hidden px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
    <div className="flex shrink-0 items-start justify-between gap-4 border-b border-border pb-4">
      <div>
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-primary shadow-sm"><ClipboardList className="h-4 w-4" /></div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">审计日志</h1>
          {settingsQuery.data ? <Badge tone={settingsQuery.data.enabled ? 'success' : 'neutral'}>{settingsQuery.data.enabled ? '已启用' : '未启用'}</Badge> : null}
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">查看操作对象、请求参数、请求结果和来源信息。</p>
      </div>
      {settingsQuery.data?.enabled ? <Button variant="secondary" disabled={logsQuery.isFetching} onClick={() => void logsQuery.refetch()}><RefreshCw className={`h-4 w-4 ${logsQuery.isFetching ? 'animate-spin' : ''}`} />刷新</Button> : null}
    </div>

    {settingsQuery.isLoading ? <div className="h-32 animate-pulse rounded-xl bg-slate-100" /> : settingsQuery.isError ? (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{getErrorMessage(settingsQuery.error, '读取审计日志状态失败')}</div>
    ) : !settingsQuery.data?.enabled ? (
      <section className="rounded-xl border border-border-subtle bg-white p-8 text-center shadow-sm">
        <ClipboardList className="mx-auto h-8 w-8 text-slate-300" />
        <h2 className="mt-3 text-base font-bold text-foreground">当前工作空间未启用审计日志</h2>
        <p className="mt-1 text-sm text-muted-foreground">前往配置中心的「审计日志」设置启用后，系统会开始记录后续操作。</p>
      </section>
    ) : (
      <section className="flex min-h-0 flex-1 flex-col gap-3">
        <TableToolbar
          searchValue={keyword}
          onSearchChange={(value) => { setKeyword(value); setPage(1); }}
          searchPlaceholder="搜索操作人、操作对象、失败原因、路径或 IP"
          action={<div className="flex items-center gap-1 rounded-lg border border-border bg-white p-1" aria-label="操作结果筛选">
            {OUTCOME_FILTERS.map(({ value, label }) => <button key={value} type="button" aria-pressed={outcome === value} onClick={() => { setOutcome(value); setPage(1); }} className={`rounded-md px-3 py-1.5 text-xs font-semibold ${outcome === value ? 'bg-primary/10 text-primary' : 'text-slate-500 hover:bg-slate-50'}`}>{label}</button>)}
          </div>}
        />
        <div className="grid gap-2 rounded-lg border border-border-subtle bg-white p-3 sm:grid-cols-2 xl:grid-cols-5">
          <input aria-label="按操作人筛选" value={actor} onChange={(event) => { setActor(event.target.value); setPage(1); }} placeholder="操作人" className="h-9 rounded-md border border-border px-3 text-sm outline-none focus:border-primary" />
          <input aria-label="按对象类型筛选" value={resourceType} onChange={(event) => { setResourceType(event.target.value); setPage(1); }} placeholder="对象类型，例如 Flink 作业" className="h-9 rounded-md border border-border px-3 text-sm outline-none focus:border-primary" />
          <label className="flex items-center gap-2 text-xs text-slate-500"><span className="shrink-0">开始日期</span><input type="date" value={fromDate} max={toDate || undefined} onChange={(event) => { setFromDate(event.target.value); setPage(1); }} className="h-9 min-w-0 flex-1 rounded-md border border-border px-2 text-sm text-slate-700 outline-none focus:border-primary" /></label>
          <label className="flex items-center gap-2 text-xs text-slate-500"><span className="shrink-0">结束日期</span><input type="date" value={toDate} min={fromDate || undefined} onChange={(event) => { setToDate(event.target.value); setPage(1); }} className="h-9 min-w-0 flex-1 rounded-md border border-border px-2 text-sm text-slate-700 outline-none focus:border-primary" /></label>
          <button type="button" onClick={() => { setActor(''); setResourceType(''); setFromDate(''); setToDate(''); setPage(1); }} className="h-9 rounded-md border border-border px-3 text-sm font-medium text-slate-600 hover:bg-slate-50">清除筛选</button>
        </div>
        <TableShell className="min-h-0 flex-1">
          <table className="w-full min-w-[1120px] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">时间</th>
                <th className="px-4 py-3 font-semibold">操作人</th>
                <th className="px-4 py-3 font-semibold">操作</th>
                <th className="px-4 py-3 font-semibold">对象</th>
                <th className="px-4 py-3 font-semibold">请求</th>
                <th className="px-4 py-3 font-semibold">客户端</th>
                <th className="px-4 py-3 font-semibold">来源 IP</th>
                <th className="px-4 py-3 font-semibold">结果</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {logsQuery.isLoading ? <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-slate-400">正在读取审计日志…</td></tr>
                : logsQuery.isError ? <tr><td colSpan={8} className="px-4 py-10 text-center text-sm text-rose-600">{getErrorMessage(logsQuery.error, '读取审计日志失败')}</td></tr>
                  : records.length ? records.map((record) => <tr key={record.id} className="hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">{formatBackendUtcDateTime(record.createdAt)}</td>
                    <td className="max-w-40 truncate px-4 py-3 font-semibold text-slate-800"><Tooltip asChild content={record.actorName}><span className="block truncate">{record.actorName}</span></Tooltip></td>
                    <td className="max-w-64 px-4 py-3 font-medium text-slate-800"><button type="button" className="text-left hover:text-primary hover:underline" onClick={() => setSelectedRecordId(record.id ?? null)}>{record.operation}</button></td>
                    <td className="max-w-52 px-4 py-3 text-xs text-slate-600">
                      {record.resourceType}{record.resourceName ? <span className="font-medium text-slate-800">{record.resourceType ? ' · ' : ''}{record.resourceName}</span> : null}
                      {record.resourceId ? <code className="text-slate-400">{record.resourceType || record.resourceName ? ' ' : ''}#{record.resourceId}</code> : null}
                      {!record.resourceType && !record.resourceName && !record.resourceId ? '-' : null}
                    </td>
                    <td className="px-4 py-3"><div className="flex items-center gap-2"><Badge tone="neutral">{record.httpMethod}</Badge><Tooltip asChild content={record.requestPath}><code className="block max-w-[420px] truncate text-xs text-slate-600">{record.requestPath}</code></Tooltip></div></td>
                    <td className="max-w-48 truncate px-4 py-3 text-xs text-slate-500"><Tooltip asChild content={record.userAgent || '-'}><span className="block truncate">{record.userAgent || '-'}</span></Tooltip></td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{record.clientIp || '-'}</td>
                    <td className="px-4 py-3"><Badge tone={record.outcome === 'SUCCESS' ? 'success' : 'danger'}>{record.outcome === 'SUCCESS' ? `成功 · ${record.statusCode}` : `失败 · ${record.statusCode}`}</Badge></td>
                  </tr>)
                  : <TableEmpty colSpan={8} message="没有匹配的审计记录" />}
            </tbody>
          </table>
        </TableShell>
        <TablePagination
          disabled={logsQuery.isFetching}
          page={page}
          pageSize={pageSize}
          pageCount={pageCount}
          total={total}
          start={total ? (page - 1) * pageSize + 1 : 0}
          end={Math.min(page * pageSize, total)}
          onPageChange={setPage}
          onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
        />
      </section>
    )}
    <Modal
      open={selectedRecordId !== null}
      onOpenChange={(open) => { if (!open) setSelectedRecordId(null); }}
      title="审计记录详情"
      description="记录工作空间内的写操作请求。密码、令牌、密钥、联系方式和环境变量会脱敏；超出采集上限的请求内容会省略。"
      size="lg"
      showFooter={false}
    >
      {detailQuery.isLoading ? <div className="h-40 animate-pulse rounded-lg bg-slate-100" />
        : detailQuery.isError ? <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{getErrorMessage(detailQuery.error, '读取审计记录失败')}</div>
          : detailQuery.data ? <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Detail label="时间" value={formatBackendUtcDateTime(detailQuery.data.createdAt)} />
              <Detail label="操作人" value={detailQuery.data.actorName} />
              <Detail label="操作" value={detailQuery.data.operation} />
              <Detail label="操作对象" value={[detailQuery.data.resourceType, detailQuery.data.resourceName, detailQuery.data.resourceId ? `#${detailQuery.data.resourceId}` : null].filter(Boolean).join(' · ') || '-'} />
              <Detail label="请求" value={`${detailQuery.data.httpMethod || ''} ${detailQuery.data.requestPath || ''}`} />
              <Detail label="请求结果" value={`${detailQuery.data.outcome === 'SUCCESS' ? '成功' : '失败'} · HTTP ${detailQuery.data.statusCode ?? '-'}`} />
              <Detail label="来源 IP" value={detailQuery.data.clientIp} />
              <Detail label="客户端" value={detailQuery.data.userAgent} />
            </div>
            {detailQuery.data.failureReason ? <section className="rounded-lg border border-rose-200 bg-rose-50 p-4">
              <h3 className="text-xs font-semibold text-rose-700">失败原因</h3>
              <p className="mt-1 whitespace-pre-wrap break-words text-sm text-rose-800">{detailQuery.data.failureReason}</p>
            </section> : null}
            <section>
              <h3 className="mb-2 text-xs font-semibold text-slate-600">请求参数</h3>
              {detailQuery.data.parameters ? <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-slate-50 p-3 text-xs leading-5 text-slate-700">{formatParameters(detailQuery.data.parameters)}</pre>
                : <p className="rounded-lg border border-border bg-slate-50 p-3 text-sm text-slate-500">无请求参数</p>}
            </section>
          </div> : null}
    </Modal>
  </main>;
}

function Detail({ label, value }: { label: string; value?: string | null }) {
  return <div className="min-w-0 rounded-lg border border-border-subtle bg-slate-50/70 p-3">
    <div className="text-[11px] font-semibold text-slate-500">{label}</div>
    <div className="mt-1 break-words text-sm text-slate-800">{value || '-'}</div>
  </div>;
}

function formatParameters(value: string): string {
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}
