'use client';

import { Badge, Button, Tooltip } from '@/components/ui';
import { TableEmpty, TablePagination } from '@/components/data-display/table-shell';
import { ColumnFilterHeader } from '@/components/data-display/table-column-controls';
import { Loader2, RefreshCw } from 'lucide-react';
import type { NotificationRecordResponse } from '@/shared/api';
import { formatBackendUtcDateTime } from '@/lib/date';
import {
  channelTypeLabel,
  deliveryChannelTypeOptions,
  deliveryReadStatusOptions,
  deliveryStatusMeta,
  deliveryStatusOptions,
  deliverySourceTypeOptions,
  sourceTypeLabel,
} from '../lib/alert-channel-display';

export function DeliveryRecordsTable({
  channelType,
  deliveryStatus,
  keyword,
  loading,
  onChannelTypeChange,
  onDeliveryStatusChange,
  onKeywordChange,
  onPageChange,
  onPageSizeChange,
  onReadStatusChange,
  onRefresh,
  onSourceTypeChange,
  page,
  pageCount,
  pageSize,
  readStatus,
  records,
  refreshing,
  sourceType,
  total,
}: {
  channelType: string;
  deliveryStatus: string;
  keyword: string;
  loading: boolean;
  onChannelTypeChange: (value: string) => void;
  onDeliveryStatusChange: (value: string) => void;
  onKeywordChange: (value: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  onReadStatusChange: (value: string) => void;
  onRefresh: () => void;
  onSourceTypeChange: (value: string) => void;
  page: number;
  pageCount: number;
  pageSize: number;
  readStatus: string;
  records: NotificationRecordResponse[];
  refreshing: boolean;
  sourceType: string;
  total: number;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="relative w-full max-w-sm">
          <span className="sr-only">搜索投递记录</span>
          <input
            value={keyword}
            onChange={(event) => onKeywordChange(event.target.value)}
            placeholder="搜索标题、内容、渠道或来源"
            className="h-9 w-full rounded-lg border border-border bg-white px-3 text-sm placeholder-slate-400 outline-none transition duration-150 focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
        </label>
        <Tooltip content="刷新">
          <Button type="button" size="icon" variant="secondary" onClick={onRefresh} disabled={refreshing} aria-label="刷新投递记录">
            {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </Button>
        </Tooltip>
      </div>
      <div className="max-h-[62vh] overflow-auto rounded-lg border border-border-subtle">
        <table className="w-full min-w-[1120px] table-fixed border-collapse text-left text-sm">
          <thead className="border-b border-border-subtle bg-slate-50/70 text-xs font-semibold text-slate-500">
            <tr>
              <th className="w-[150px] px-5 py-3 font-semibold">时间</th>
              <th className="w-[160px] px-5 py-3 font-semibold">渠道</th>
              <th className="w-[125px] px-5 py-3 font-semibold">
                <ColumnFilterHeader
                  activeValue={channelType}
                  label="类型"
                  onChange={onChannelTypeChange}
                  options={deliveryChannelTypeOptions}
                />
              </th>
              <th className="w-[220px] px-5 py-3 font-semibold">
                <ColumnFilterHeader
                  activeValue={sourceType}
                  label="来源"
                  onChange={onSourceTypeChange}
                  options={deliverySourceTypeOptions}
                />
              </th>
              <th className="w-[125px] px-5 py-3 font-semibold">
                <ColumnFilterHeader
                  activeValue={deliveryStatus}
                  label="状态"
                  onChange={onDeliveryStatusChange}
                  options={deliveryStatusOptions}
                />
              </th>
              <th className="w-[100px] px-5 py-3 font-semibold">
                <ColumnFilterHeader
                  activeValue={readStatus}
                  label="阅读"
                  onChange={onReadStatusChange}
                  options={deliveryReadStatusOptions}
                />
              </th>
              <th className="px-5 py-3 font-semibold">内容</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle bg-white">
            {loading ? (
              <tr>
                <td className="px-5 py-10 text-center text-sm font-medium text-slate-400" colSpan={7}>
                  <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                </td>
              </tr>
            ) : records.length ? (
              records.map((record) => <DeliveryRecordRow key={record.id} record={record} />)
            ) : (
              <TableEmpty colSpan={7} message="暂无告警投递记录" />
            )}
          </tbody>
        </table>
      </div>
      <TablePagination
        disabled={loading}
        end={Math.min(page * pageSize, total)}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
        page={page}
        pageCount={pageCount}
        pageSize={pageSize}
        start={total ? (page - 1) * pageSize + 1 : 0}
        total={total}
      />
    </div>
  );
}

function DeliveryRecordRow({ record }: { record: NotificationRecordResponse }) {
  const statusMeta = deliveryStatusMeta(record.deliveryStatus);
  const statusBadge = (
    <Badge tone={statusMeta.tone} className="text-[10px]">
      {statusMeta.label}
    </Badge>
  );

  return (
    <tr className="transition-colors hover:bg-slate-50/50">
      <td className="whitespace-nowrap px-5 py-3 text-xs font-semibold text-slate-500">
        {formatBackendUtcDateTime(record.createdAt)}
      </td>
      <td className="px-5 py-3">
        <div className="truncate text-xs font-bold text-slate-900">{record.channelName || '站内通知'}</div>
      </td>
      <td className="px-5 py-3">
        <Badge className="text-[10px]">{channelTypeLabel(record.channelType)}</Badge>
      </td>
      <td className="px-5 py-3">
        <div className="truncate text-xs font-bold text-slate-800">{sourceTypeLabel(record.sourceType)}</div>
        <div className="mt-0.5 truncate text-[11px] font-medium text-slate-500">{record.sourceName || '-'}</div>
      </td>
      <td className="px-5 py-3">
        {record.deliveryStatus === 'FAILED' && record.deliveryError ? (
          <Tooltip content={record.deliveryError}>
            {statusBadge}
          </Tooltip>
        ) : statusBadge}
      </td>
      <td className="px-5 py-3">
        <Badge tone={record.readAt ? 'neutral' : 'warning'} className="text-[10px]">
          {record.readAt ? '已读' : '未读'}
        </Badge>
      </td>
      <td className="px-5 py-3">
        <div className="line-clamp-1 text-xs font-bold text-slate-800">{record.title || '-'}</div>
        <div className="mt-0.5 line-clamp-1 text-[11px] font-medium text-slate-500">{record.content || '-'}</div>
      </td>
    </tr>
  );
}
