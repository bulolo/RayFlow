'use client';

import { Field, SelectField } from '@/components/ui';
import { useQuery } from '@tanstack/react-query';
import { getListServerConnectionsQueryKey, listServerConnections } from '@/shared/api';
import { JobBasicSettingsFields, SettingsSectionTitle, type SettingsPanelProps } from './settings-panel-shared';

export function ShellSettingsPanel({ draft, groupOptions, onChange }: SettingsPanelProps) {
  const connections = useQuery({
    queryKey: getListServerConnectionsQueryKey(),
    queryFn: listServerConnections,
  });

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="mb-3 border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">
        Shell 作业配置
      </div>
      <div className="space-y-4">
        <section className="space-y-3">
          <SettingsSectionTitle>基本信息</SettingsSectionTitle>
          <JobBasicSettingsFields
            draft={draft}
            groupOptions={groupOptions}
            onChange={onChange}
            tagPlaceholder="例如：shell,maintenance"
          />
        </section>
        <section className="space-y-3 border-t border-border-subtle pt-4">
          <SettingsSectionTitle>运行配置</SettingsSectionTitle>
          <SelectField
            label="目标服务器"
            value={String(draft.serverConnectionId ?? '')}
            onValueChange={(value) => onChange({ ...draft, serverConnectionId: Number(value) || undefined })}
            options={[
              { label: '选择服务器连接', value: '' },
              ...(connections.data?.list ?? []).map((server) => ({
                label: `${server.connectionName} (${server.username}@${server.host}:${server.port})`,
                value: String(server.id),
              })),
            ]}
            required
            error={!draft.serverConnectionId ? '请选择目标服务器' : undefined}
            hint="没有可选服务器？请先到资源中心 → 服务器完成连接配置与检测。"
          />
          <Field
            label="远端工作目录（可选）"
            placeholder="例如 /opt/rayflow/scripts"
            value={draft.shellWorkingDirectory ?? ''}
            onChange={(event) => onChange({ ...draft, shellWorkingDirectory: event.target.value })}
          />
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium leading-5 text-emerald-800">
            服务器、工作目录和脚本会随发布版本固化；任务调度只引用该发布版本。
          </p>
        </section>
      </div>
    </div>
  );
}
