'use client';

import { useState } from 'react';
import { Bell, ClipboardList, Loader2, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Badge, Button, ConfirmModal, Field, Modal, Toggle, SectionHeader, Tooltip } from '@/components/ui';
import { TableEmpty, TablePagination, TableShell, TableToolbar } from '@/components/data-display/table-shell';
import {
  type NotificationChannelRequest,
  type NotificationChannelResponse,
  useCreateNotificationChannel,
  useDeleteNotificationChannel,
  useListNotificationChannels,
  useListNotificationRecords,
  useTestNotificationChannel,
  useUpdateNotificationChannel,
} from '@/shared/api';
import { cn } from '@/lib/utils';
import { DeliveryRecordsTable } from './alert-delivery-records-table';
import { CHANNEL_META, normalizeChannelType, type NotificationChannelType } from '../lib/alert-channel-display';
import { getErrorMessage } from '@/lib/error-message';


type DraftState = {
  id?: number;
  name: string;
  type: NotificationChannelType;
  webhookUrl: string;
  secret: string;
  enabled: boolean;
};

const EMPTY_DRAFT: DraftState = {
  name: '',
  type: 'feishu',
  webhookUrl: '',
  secret: '',
  enabled: true,
};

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
