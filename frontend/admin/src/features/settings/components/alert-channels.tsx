'use client';

import { useState } from 'react';
import { Bell, ClipboardList, Loader2, Pencil, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Badge, Button, ConfirmModal, Field, Modal, Toggle, SectionHeader, Tooltip } from '@/components/ui';
import { TableEmpty, TablePagination, TableShell, TableToolbar } from '@/components/data-display/table-shell';
import { ColumnFilterHeader, type ColumnFilterOption } from '@/components/data-display/table-column-controls';
import {
  type NotificationChannelRequest,
  type NotificationChannelResponse,
  type NotificationRecordResponse,
  useCreateNotificationChannel,
  useDeleteNotificationChannel,
  useListNotificationChannels,
  useListNotificationRecords,
  useTestNotificationChannel,
  useUpdateNotificationChannel,
} from '@/shared/api';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/error-message';
import { formatBackendUtcDateTime } from '@/lib/date';

type NotificationChannelType = 'feishu' | 'webhook' | 'dingtalk' | 'wecom' | 'inapp';

type DraftState = {
  id?: number;
  name: string;
  type: NotificationChannelType;
  webhookUrl: string;
  secret: string;
  enabled: boolean;
};

const CHANNEL_META: Record<NotificationChannelType, { label: string; hint: string; hasSecret: boolean; needsUrl: boolean }> = {
  feishu: { label: '飞书', hint: '飞书群自定义机器人的 Webhook 地址', hasSecret: false, needsUrl: true },
  webhook: { label: '通用 Webhook', hint: '任意接收 JSON 的 HTTP 地址', hasSecret: false, needsUrl: true },
  dingtalk: { label: '钉钉', hint: '钉钉群机器人 Webhook，可选加签 secret', hasSecret: true, needsUrl: true },
  wecom: { label: '企业微信', hint: '企业微信群机器人的 Webhook 地址', hasSecret: false, needsUrl: true },
  inapp: { label: '站内通知', hint: '控制台内实时提示，无需填写地址', hasSecret: false, needsUrl: false },
};

const EMPTY_DRAFT: DraftState = {
  name: '',
  type: 'feishu',
  webhookUrl: '',
  secret: '',
  enabled: true,
};

const DELIVERY_CHANNEL_TYPE_OPTIONS: Array<ColumnFilterOption> = [
  { key: 'all', label: '全部' },
  { key: 'inapp', label: '站内通知' },
  { key: 'wecom', label: '企业微信' },
  { key: 'dingtalk', label: '钉钉' },
  { key: 'feishu', label: '飞书' },
  { key: 'webhook', label: 'Webhook' },
];

const DELIVERY_SOURCE_TYPE_OPTIONS: Array<ColumnFilterOption> = [
  { key: 'all', label: '全部' },
  { key: 'FLINK_JOB', label: 'Flink 作业' },
  { key: 'STARROCKS_SQL_JOB', label: 'StarRocks SQL 作业' },
  { key: 'SCHEDULER_WORKFLOW', label: '工作流' },
  { key: 'CHANNEL_TEST', label: '渠道测试' },
];

const DELIVERY_STATUS_OPTIONS: Array<ColumnFilterOption> = [
  { key: 'all', label: '全部' },
  { key: 'SUCCESS', label: '发送成功' },
  { key: 'PENDING', label: '发送中' },
  { key: 'FAILED', label: '发送失败' },
];

const DELIVERY_READ_STATUS_OPTIONS: Array<ColumnFilterOption> = [
  { key: 'all', label: '全部' },
  { key: 'unread', label: '未读' },
  { key: 'read', label: '已读' },
];

function normalizeChannelType(type?: string): NotificationChannelType {
  return type && type in CHANNEL_META ? (type as NotificationChannelType) : 'feishu';
}

function channelTypeLabel(type?: string) {
  return CHANNEL_META[normalizeChannelType(type)].label;
}

function sourceTypeLabel(type?: string) {
  const labels: Record<string, string> = {
    CHANNEL_TEST: '渠道测试',
    FLINK_JOB: 'Flink 作业',
    STARROCKS_SQL_JOB: 'StarRocks SQL 作业',
    SCHEDULER_WORKFLOW: '工作流',
  };
  return type ? labels[type] ?? type : '系统通知';
}

function deliveryStatusMeta(status?: string) {
  if (status === 'FAILED') {
    return { label: '发送失败', tone: 'danger' as const };
  }
  if (status === 'PENDING') {
    return { label: '发送中', tone: 'warning' as const };
  }
  return { label: '发送成功', tone: 'success' as const };
}

function toDraft(channel: NotificationChannelResponse): DraftState {
  return {
    id: channel.id,
    name: channel.name ?? '',
    type: normalizeChannelType(channel.type),
    webhookUrl: channel.config?.webhook_url ?? '',
    secret: '',
    enabled: channel.enabled ?? true,
  };
}

export function AlertChannels() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [keyword, setKeyword] = useState('');
  const { data, isLoading, isFetching, refetch } = useListNotificationChannels({
    isPager: 1,
    keyword: keyword.trim() || undefined,
    page,
    size: pageSize,
  });
  const channels = data?.list ?? [];
  const total = data?.pagination?.total ?? channels.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const createMut = useCreateNotificationChannel();
  const updateMut = useUpdateNotificationChannel();
  const deleteMut = useDeleteNotificationChannel();
  const testMut = useTestNotificationChannel();
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [pendingDeleteChannel, setPendingDeleteChannel] = useState<NotificationChannelResponse | null>(null);
  const [deliveryRecordsOpen, setDeliveryRecordsOpen] = useState(false);
  const [deliveryPage, setDeliveryPage] = useState(1);
  const [deliveryPageSize, setDeliveryPageSize] = useState(10);
  const [deliveryKeyword, setDeliveryKeyword] = useState('');
  const [deliveryChannelType, setDeliveryChannelType] = useState('all');
  const [deliverySourceType, setDeliverySourceType] = useState('all');
  const [deliveryStatus, setDeliveryStatus] = useState('all');
  const [deliveryReadStatus, setDeliveryReadStatus] = useState('all');
  const {
    data: deliveryRecordsData,
    isFetching: recordsFetching,
    isLoading: recordsLoading,
    refetch: refetchDeliveryRecords,
  } = useListNotificationRecords(
    {
      isPager: 1,
      page: deliveryPage,
      size: deliveryPageSize,
      keyword: deliveryKeyword.trim() || undefined,
      channelType: deliveryChannelType === 'all' ? undefined : deliveryChannelType,
      sourceType: deliverySourceType === 'all' ? undefined : deliverySourceType,
      deliveryStatus: deliveryStatus === 'all' ? undefined : deliveryStatus,
      readStatus: deliveryReadStatus === 'all' ? undefined : deliveryReadStatus,
    },
    {
      query: {
        enabled: deliveryRecordsOpen,
        refetchOnWindowFocus: false,
      },
    },
  );
  const deliveryRecords = deliveryRecordsData?.list ?? [];
  const deliveryTotal = deliveryRecordsData?.pagination?.total ?? deliveryRecords.length;
  const deliveryPageCount = Math.max(1, Math.ceil(deliveryTotal / deliveryPageSize));

  const saving = createMut.isPending || updateMut.isPending;
  const dirtyValid =
    draft && draft.name.trim() && (!CHANNEL_META[draft.type].needsUrl || draft.webhookUrl.trim());

  async function handleSave() {
    if (!draft) return;
    const config: Record<string, string> = {};
    if (CHANNEL_META[draft.type].needsUrl) {
      config.webhook_url = draft.webhookUrl.trim();
    }
    if (CHANNEL_META[draft.type].hasSecret && draft.secret.trim()) {
      config.secret = draft.secret.trim();
    }
    const payload: NotificationChannelRequest = {
      name: draft.name.trim(),
      type: draft.type,
      config,
      enabled: draft.enabled,
    };
    try {
      if (draft.id) {
        await updateMut.mutateAsync({ id: draft.id, data: payload });
      } else {
        await createMut.mutateAsync({ data: payload });
      }
      await refetch();
      setDraft(null);
    } catch (error) {
      toast.error(getErrorMessage(error, '保存告警渠道失败'));
    }
  }

  async function handleDelete(channel: NotificationChannelResponse) {
    if (!channel.id || channel.systemBuiltIn) return;
    try {
      await deleteMut.mutateAsync({ id: channel.id });
      await refetch();
      setPendingDeleteChannel(null);
    } catch (error) {
      toast.error(getErrorMessage(error, '删除告警渠道失败'));
    }
  }

  async function handleTest(channel: NotificationChannelResponse) {
    if (!channel.id) return;
    try {
      const ok = await testMut.mutateAsync({ id: channel.id });
      if (ok) {
        toast.success(`渠道「${channel.name}」测试成功`);
      } else {
        toast.error(`渠道「${channel.name}」测试失败`);
      }
      if (deliveryRecordsOpen) {
        await refetchDeliveryRecords();
      }
    } catch (error) {
      if (deliveryRecordsOpen) {
        await refetchDeliveryRecords();
      }
      toast.error(getErrorMessage(error, '测试告警渠道失败'));
    }
  }

  return (
    <div className="w-full space-y-6">
      <SectionHeader
        title="告警渠道"
        description="配置工作空间级别的告警通知方式。作业和资源检查可引用这些渠道。"
        action={
          <div className="flex items-center gap-2">
            <Button onClick={() => setDeliveryRecordsOpen(true)} variant="secondary" className="h-9 px-4 text-xs font-bold">
              <ClipboardList className="mr-1 h-4 w-4" />
              投递记录
            </Button>
            <Button onClick={() => setDraft({ ...EMPTY_DRAFT })} variant="primary" className="h-9 px-5 text-xs font-bold shadow-sm">
              <Plus className="mr-1 h-4 w-4" />
              新增渠道
            </Button>
          </div>
        }
      />

      <TableToolbar
        onSearchChange={(value) => {
          setKeyword(value);
          setPage(1);
        }}
        searchPlaceholder="搜索渠道名称或类型"
        searchValue={keyword}
      />

      <TableShell>
        <table className="w-full border-collapse text-left text-sm">
          <thead className="border-b border-border-subtle bg-slate-50/70 text-xs font-semibold text-slate-500">
            <tr>
              <th className="px-5 py-3 font-semibold">渠道名称</th>
              <th className="px-5 py-3 font-semibold">类型</th>
              <th className="px-5 py-3 font-semibold">状态</th>
              <th className="px-5 py-3 text-right font-semibold">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle bg-white">
            {isLoading ? (
              <tr>
                <td className="px-5 py-12 text-center text-sm font-medium text-slate-400" colSpan={4}>
                  <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                </td>
              </tr>
            ) : channels.length ? (
              channels.map((channel) => {
                const channelType = normalizeChannelType(channel.type);
                const systemBuiltIn = Boolean(channel.systemBuiltIn);
                return (
                <tr key={channel.id} className="transition-colors hover:bg-slate-50/50">
                  <td className="px-5 py-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <Bell className="h-4 w-4 shrink-0 text-primary" />
                      <span className="truncate font-bold text-slate-900">{channel.name}</span>
                      {systemBuiltIn ? <Badge tone="info" className="shrink-0 text-[10px]">系统</Badge> : null}
                    </div>
                  </td>
                  <td className="px-5 py-3">
                    <Badge className="text-[10px]">{CHANNEL_META[channelType]?.label ?? channel.type}</Badge>
                  </td>
                  <td className="px-5 py-3">
                    <Badge tone={channel.enabled === false ? 'neutral' : 'success'}>
                      {channel.enabled === false ? '已停用' : '启用'}
                    </Badge>
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex justify-end gap-1.5">
                      <Tooltip content="测试" side="top">
                        <Button
                          onClick={() => void handleTest(channel)}
                          disabled={testMut.isPending}
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          aria-label="测试"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </Button>
                      </Tooltip>
                      <Tooltip content={systemBuiltIn ? '系统内置渠道不可编辑' : '编辑'} side="top">
                        <Button
                          onClick={() => setDraft(toDraft(channel))}
                          disabled={systemBuiltIn}
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          aria-label="编辑"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </Tooltip>
                      <Tooltip content={systemBuiltIn ? '系统内置渠道不可删除' : '删除'} side="top">
                        <Button
                          onClick={() => setPendingDeleteChannel(channel)}
                          disabled={deleteMut.isPending || systemBuiltIn}
                          variant="ghost"
                          className="h-7 w-7 p-0 text-rose-600 hover:text-rose-700"
                          aria-label="删除"
                        >
                          {deleteMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                        </Button>
                      </Tooltip>
                    </div>
                  </td>
                </tr>
                );
              })
            ) : (
              <TableEmpty colSpan={4} message="还没有配置告警渠道" />
            )}
          </tbody>
        </table>
        <TablePagination
          disabled={isLoading || isFetching}
          end={Math.min(page * pageSize, total)}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPage(1);
            setPageSize(size);
          }}
          page={page}
          pageCount={pageCount}
          pageSize={pageSize}
          start={(page - 1) * pageSize + 1}
          total={total}
        />
      </TableShell>
      <Modal
        open={deliveryRecordsOpen}
        onOpenChange={setDeliveryRecordsOpen}
        title="告警投递记录"
        description="查看全部站内通知、企业微信、钉钉、飞书和 Webhook 的发送结果。"
        showSubmit={false}
        size="wide"
      >
        <DeliveryRecordsTable
          channelType={deliveryChannelType}
          deliveryStatus={deliveryStatus}
          keyword={deliveryKeyword}
          loading={recordsLoading || recordsFetching}
          onChannelTypeChange={(value) => {
            setDeliveryChannelType(value);
            setDeliveryPage(1);
          }}
          onDeliveryStatusChange={(value) => {
            setDeliveryStatus(value);
            setDeliveryPage(1);
          }}
          onKeywordChange={(value) => {
            setDeliveryKeyword(value);
            setDeliveryPage(1);
          }}
          onPageChange={setDeliveryPage}
          onPageSizeChange={(size) => {
            setDeliveryPage(1);
            setDeliveryPageSize(size);
          }}
          onReadStatusChange={(value) => {
            setDeliveryReadStatus(value);
            setDeliveryPage(1);
          }}
          onSourceTypeChange={(value) => {
            setDeliverySourceType(value);
            setDeliveryPage(1);
          }}
          onRefresh={() => void refetchDeliveryRecords()}
          page={deliveryPage}
          pageCount={deliveryPageCount}
          pageSize={deliveryPageSize}
          readStatus={deliveryReadStatus}
          records={deliveryRecords}
          refreshing={recordsFetching}
          sourceType={deliverySourceType}
          total={deliveryTotal}
        />
      </Modal>
      <Modal
        open={Boolean(draft)}
        onOpenChange={(open) => {
          if (!open) setDraft(null);
        }}
        title={draft?.id ? '编辑告警渠道' : '新增告警渠道'}
        description="配置工作空间级别的通知接收方式，保存后可直接用于告警发送。"
        submitLabel="保存"
        closeDisabled={saving}
        submitDisabled={!dirtyValid || saving}
        onSubmit={() => void handleSave()}
        size="lg"
      >
        {draft ? (
          <div className="grid gap-5">
            <Field
              label="渠道名称"
              placeholder="如：运维飞书群"
              value={draft.name}
              error={!draft.name.trim() ? '渠道名称不能为空' : ''}
              required
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />

            <div>
              <span className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                渠道类型
                <span className="text-rose-500">*</span>
              </span>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                {(Object.keys(CHANNEL_META) as NotificationChannelType[]).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setDraft({ ...draft, type })}
                    className={cn(
                      'h-10 rounded-lg border px-3 text-sm font-bold transition-all',
                      draft.type === type
                        ? 'border-primary bg-primary/5 text-primary shadow-sm'
                        : 'border-border text-muted-foreground hover:border-primary/40 hover:text-slate-900',
                    )}
                  >
                    {CHANNEL_META[type].label}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] leading-5 text-muted-foreground">{CHANNEL_META[draft.type].hint}</p>
            </div>

            {CHANNEL_META[draft.type].needsUrl ? (
              <Field
                label="Webhook 地址"
                placeholder="https://..."
                value={draft.webhookUrl}
                error={!draft.webhookUrl.trim() ? 'Webhook 地址不能为空' : ''}
                required
                onChange={(event) => setDraft({ ...draft, webhookUrl: event.target.value })}
              />
            ) : null}

            {CHANNEL_META[draft.type].hasSecret ? (
              <Field
                label="加签 Secret"
                placeholder={draft.id ? '留空表示不修改' : '钉钉机器人安全设置的加签密钥'}
                value={draft.secret}
                onChange={(event) => setDraft({ ...draft, secret: event.target.value })}
              />
            ) : null}

            <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-slate-50 px-4 py-3">
              <div>
                <div className="text-sm font-bold text-foreground">启用渠道</div>
                <div className="mt-0.5 text-xs font-medium text-muted-foreground">停用后不会被告警发送流程使用。</div>
              </div>
              <Toggle checked={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} />
            </div>
          </div>
        ) : null}
      </Modal>
      <ConfirmModal
        description={`删除后将停用告警渠道「${pendingDeleteChannel?.name ?? ''}」，相关通知策略需要重新绑定。`}
        onConfirm={() => void (pendingDeleteChannel ? handleDelete(pendingDeleteChannel) : Promise.resolve())}
        onClose={() => setPendingDeleteChannel(null)}
        open={Boolean(pendingDeleteChannel)}
        title="删除告警渠道"
        tone="danger"
      />
    </div>
  );
}

function DeliveryRecordsTable({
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
                  options={DELIVERY_CHANNEL_TYPE_OPTIONS}
                />
              </th>
              <th className="w-[220px] px-5 py-3 font-semibold">
                <ColumnFilterHeader
                  activeValue={sourceType}
                  label="来源"
                  onChange={onSourceTypeChange}
                  options={DELIVERY_SOURCE_TYPE_OPTIONS}
                />
              </th>
              <th className="w-[125px] px-5 py-3 font-semibold">
                <ColumnFilterHeader
                  activeValue={deliveryStatus}
                  label="状态"
                  onChange={onDeliveryStatusChange}
                  options={DELIVERY_STATUS_OPTIONS}
                />
              </th>
              <th className="w-[100px] px-5 py-3 font-semibold">
                <ColumnFilterHeader
                  activeValue={readStatus}
                  label="阅读"
                  onChange={onReadStatusChange}
                  options={DELIVERY_READ_STATUS_OPTIONS}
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
