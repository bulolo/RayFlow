'use client';

import { useMemo } from 'react';
import type { JobRequest } from '@/shared/api';
import { useDevelopmentNotificationChannels } from '@/features/development/hooks/use-development-options';
import { SelectField } from '@/components/ui';
import { JobAlertRecipientsField } from './job-alert-recipients-field';
import { InfoRow } from '@/features/development/components/job-editor-shared';
import { useAuthStore } from '@/stores/auth-store';
import {
  FLINK_JOB_ALERT_RULE_OPTIONS,
  formatFlinkJobAlertRules,
} from '@/features/development/lib/job-alerts';

export function AlertSettingsPanel({
  draft,
  onChange,
}: {
  draft: JobRequest;
  onChange: (value: JobRequest) => void;
}) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const channels = useDevelopmentNotificationChannels(hasToken);
  const enabledChannels = useMemo(
    () => (channels.data ?? []).filter((channel) => channel.enabled !== false && channel.id),
    [channels.data],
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
          告警配置会随作业发布版本固化；修改后需重新发布版本，运行工作流或作业时才会按新策略通知。
        </div>
        <SelectField
          label="通知渠道"
          value={String(draft.alertChannelId ?? '')}
          onValueChange={(value) => {
            const channelId = Number(value) || undefined;
            onChange({
              ...draft,
              alertChannelId: channelId,
              alertRecipients: '',
              alertRule: channelId ? (draft.alertRule || 'FAILED') : '',
            });
          }}
          options={channelOptions}
        />
        {draft.alertChannelId ? (
          <>
            <JobAlertRecipientsField
              channelType={selectedChannel?.type}
              value={draft.alertRecipients}
              onChange={(value) => onChange({ ...draft, alertRecipients: value })}
            />
            <div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">触发策略</div>
              <div className="grid gap-2 rounded-lg border border-border bg-slate-50/50 p-2.5">
                {FLINK_JOB_ALERT_RULE_OPTIONS.map((item) => (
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
              <InfoRow label="触发条件" value={formatFlinkJobAlertRules(alertRules)} />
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
