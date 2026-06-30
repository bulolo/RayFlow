'use client';

import { useState } from 'react';
import { ArrowLeft, Bell, Loader2, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Button, Toggle } from '@/components/ui';
import { SettingsCard, SettingsSectionHeader } from '@/components/settings-sections';
import {
  type NotificationChannelResp,
  type NotificationChannelType,
  useCreateNotificationChannel,
  useDeleteNotificationChannel,
  useNotificationChannels,
  useTestNotificationChannel,
  useUpdateNotificationChannel,
} from '@/lib/notification-channels';
import { cn } from '@/lib/utils';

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

function toDraft(channel: NotificationChannelResp): DraftState {
  return {
    id: channel.id,
    name: channel.name ?? '',
    type: channel.type ?? 'feishu',
    webhookUrl: channel.config?.webhook_url ?? '',
    secret: '',
    enabled: channel.enabled ?? true,
  };
}

export function AlertChannelsPanel() {
  const { data, isLoading } = useNotificationChannels();
  const channels = data?.list ?? [];
  const createMut = useCreateNotificationChannel();
  const updateMut = useUpdateNotificationChannel();
  const deleteMut = useDeleteNotificationChannel();
  const testMut = useTestNotificationChannel();
  const [draft, setDraft] = useState<DraftState | null>(null);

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
    const payload = {
      name: draft.name.trim(),
      type: draft.type,
      config,
      enabled: draft.enabled,
    };
    if (draft.id) {
      await updateMut.mutateAsync({ id: draft.id, data: payload });
    } else {
      await createMut.mutateAsync(payload);
    }
    setDraft(null);
  }

  async function handleDelete(channel: NotificationChannelResp) {
    if (!window.confirm(`确定删除告警渠道「${channel.name}」吗？`)) return;
    await deleteMut.mutateAsync(channel.id);
  }

  async function handleTest(channel: NotificationChannelResp) {
    const ok = await testMut.mutateAsync(channel.id);
    if (ok) {
      toast.success(`渠道「${channel.name}」测试成功`);
    } else {
      toast.error(`渠道「${channel.name}」测试失败`);
    }
  }

  if (draft) {
    return (
      <div className="max-w-4xl space-y-6">
        <SettingsSectionHeader
          title={draft.id ? '编辑告警渠道' : '新增告警渠道'}
          description="选择渠道类型并填写接收地址。"
          action={
            <Button variant="ghost" onClick={() => setDraft(null)} className="h-9 px-3 text-xs font-bold">
              <ArrowLeft className="mr-1 h-4 w-4" />
              返回列表
            </Button>
          }
        />

        <SettingsCard title="渠道配置">
          <div className="space-y-4 p-5">
            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">渠道名称</label>
              <input
                className="h-9 w-full rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/20"
                placeholder="如：运维飞书群"
                value={draft.name}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">渠道类型</label>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                {(Object.keys(CHANNEL_META) as NotificationChannelType[]).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setDraft({ ...draft, type })}
                    className={cn(
                      'rounded-lg border px-3 py-2 text-sm font-medium transition-all',
                      draft.type === type
                        ? 'border-primary bg-primary/5 text-primary'
                        : 'border-border text-muted-foreground hover:border-primary/40',
                    )}
                  >
                    {CHANNEL_META[type].label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{CHANNEL_META[draft.type].hint}</p>
            </div>

            {CHANNEL_META[draft.type].needsUrl ? (
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Webhook 地址</label>
                <input
                  className="h-9 w-full rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/20"
                  placeholder="https://..."
                  value={draft.webhookUrl}
                  onChange={(event) => setDraft({ ...draft, webhookUrl: event.target.value })}
                />
              </div>
            ) : null}

            {CHANNEL_META[draft.type].hasSecret ? (
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">加签 Secret</label>
                <input
                  className="h-9 w-full rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-primary/50 focus:ring-1 focus:ring-primary/20"
                  placeholder={draft.id ? '留空表示不修改' : '钉钉机器人安全设置的加签密钥'}
                  value={draft.secret}
                  onChange={(event) => setDraft({ ...draft, secret: event.target.value })}
                />
              </div>
            ) : null}

            <div className="flex items-center justify-between pt-1">
              <label className="text-sm font-medium text-foreground">启用</label>
              <Toggle checked={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} />
            </div>
          </div>
        </SettingsCard>

        <div className="flex justify-end gap-2">
          <Button onClick={() => setDraft(null)} className="h-9 px-4 text-xs font-bold">取消</Button>
          <Button onClick={() => void handleSave()} disabled={!dirtyValid || saving} variant="primary" className="h-9 px-4 text-xs font-bold shadow-sm">
            {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            保存
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl space-y-6">
      <SettingsSectionHeader
        title="告警渠道"
        description="配置组织级别的告警通知方式。作业和资源检查可引用这些渠道。"
        action={
          <Button onClick={() => setDraft({ ...EMPTY_DRAFT })} variant="primary" className="h-9 px-5 text-xs font-bold shadow-sm">
            <Plus className="mr-1 h-4 w-4" />
            新增渠道
          </Button>
        }
      />

      {isLoading ? (
        <div className="flex justify-center py-16 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : channels.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/30 py-16 text-center">
          <div className="rounded-full bg-primary/10 p-3">
            <Bell className="h-6 w-6 text-primary" />
          </div>
          <p className="text-sm font-medium text-foreground">还没有配置告警渠道</p>
          <p className="max-w-sm text-xs text-muted-foreground">添加飞书、Webhook、钉钉、企业微信或站内通知渠道，异常时即可发送通知。</p>
          <Button onClick={() => setDraft({ ...EMPTY_DRAFT })} className="mt-1 h-8 px-3 text-xs font-bold">
            <Plus className="mr-1 h-4 w-4" />
            新增渠道
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {channels.map((channel) => (
            <div key={channel.id} className="flex items-center justify-between rounded-xl border border-border-subtle bg-white px-5 py-4 shadow-card">
              <div className="flex min-w-0 items-center gap-3">
                <div className="rounded-lg bg-primary/10 p-2 shrink-0">
                  <Bell className="h-4 w-4 text-primary" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-foreground">{channel.name}</span>
                    <Badge className="text-[10px]">{CHANNEL_META[channel.type]?.label ?? channel.type}</Badge>
                    {channel.enabled === false ? <Badge tone="neutral">已停用</Badge> : null}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {channel.config?.webhook_url || (channel.type === 'inapp' ? '控制台内实时提示' : '')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <Button onClick={() => void handleTest(channel)} disabled={testMut.isPending} variant="ghost" className="h-8 px-2.5 text-xs font-bold">
                  <Send className="mr-1 h-3.5 w-3.5" />
                  测试
                </Button>
                <Button onClick={() => setDraft(toDraft(channel))} variant="ghost" className="h-8 w-8 p-0">
                  <Pencil className="h-4 w-4 text-muted-foreground" />
                </Button>
                <Button onClick={() => void handleDelete(channel)} disabled={deleteMut.isPending} variant="ghost" className="h-8 w-8 p-0">
                  {deleteMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4 text-destructive/70" />}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
