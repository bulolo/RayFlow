'use client';

import { useMemo } from 'react';
import type { FlinkJobRequest } from '@/shared/api';
import { useListNotificationChannels } from '@/shared/api';
import { LARGE_PAGE_PARAMS } from '@/shared/api/pagination';
import { SelectField } from '@/components/ui';
import { InfoRow } from '@/features/development/components/job-editor-shared';
import { useAuthStore } from '@/stores/auth-store';

export function AlertSettingsPanel({
  draft,
  onChange,
}: {
  draft: FlinkJobRequest;
  onChange: (value: FlinkJobRequest) => void;
}) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const channels = useListNotificationChannels(LARGE_PAGE_PARAMS, { query: { enabled: hasToken, refetchOnMount: 'always' } });
  const enabledChannels = useMemo(
    () => (channels.data?.list ?? []).filter((channel) => channel.enabled !== false && channel.id),
    [channels.data?.list],
  );
  const channelOptions = useMemo(
    () => [
      { label: '不启用告警渠道', value: '' },
      ...enabledChannels.map((channel) => ({
        label: `${channel.name} (${channel.type})`,
        value: String(channel.id),
      })),
    ],
    [enabledChannels],
  );
  const alertRules = useMemo(
    () => new Set((draft.alertRule ?? 'FAILED').split(',').map((s) => s.trim()).filter(Boolean)),
    [draft.alertRule],
  );
  const selectedChannel = useMemo(
    () => enabledChannels.find((channel) => channel.id === draft.alertChannelId),
    [draft.alertChannelId, enabledChannels],
  );

  function toggleAlertRule(rule: string) {
    const nextRules = new Set(alertRules);
    if (nextRules.has(rule)) {
      nextRules.delete(rule);
    } else {
      nextRules.add(rule);
    }
    onChange({ ...draft, alertRule: Array.from(nextRules).join(',') });
  }

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="mb-3 border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">告警配置</div>
      <div className="space-y-4">
        <div className="rounded-lg border border-amber-100 bg-amber-50 px-3 py-2 text-xs font-semibold leading-relaxed text-amber-700">
          告警配置会随 Flink 作业发布版本固化；修改后需重新发布版本，运行工作流或作业时才会按新策略通知。
        </div>
        <SelectField
          label="通知渠道"
          value={String(draft.alertChannelId ?? '')}
          onValueChange={(value) => {
            const channelId = Number(value) || undefined;
            onChange({
              ...draft,
              alertChannelId: channelId,
              alertRule: channelId ? (draft.alertRule || 'FAILED') : '',
            });
          }}
          options={channelOptions}
        />
        {draft.alertChannelId ? (
          <>
            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">触发策略</div>
              <div className="grid gap-2 rounded-lg border border-border bg-slate-50/50 p-2.5">
                {[
                  { label: '运行失败', value: 'FAILED' },
                  { label: '作业取消', value: 'CANCELED' },
                  { label: '运行完成', value: 'FINISHED' },
                ].map((item) => (
                  <label key={item.value} className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs font-semibold text-slate-700 hover:bg-white">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary/20"
                      checked={alertRules.has(item.value)}
                      onChange={() => toggleAlertRule(item.value)}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="rounded-lg border border-border bg-zinc-50 px-3 py-2 text-xs font-medium text-muted-foreground">
              <InfoRow label="当前渠道" value={selectedChannel ? `${selectedChannel.name} (${selectedChannel.type})` : '当前渠道不可用'} />
              <InfoRow label="触发条件" value={alertRules.size ? Array.from(alertRules).join(', ') : '未选择'} />
            </div>
          </>
        ) : (
          <div className="rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-4 text-center text-xs font-semibold text-muted-foreground">
            当前作业未启用告警。选择通知渠道后可配置触发策略。
          </div>
        )}
      </div>
    </div>
  );
}
