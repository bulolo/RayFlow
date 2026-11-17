'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, SectionCard, SectionHeader, SectionRow, SelectField, Toggle } from '@/components/ui';
import { getAuditLogSettings, updateAuditLogSettings } from '@/shared/api';
import { useWorkspacePermissions, hasWorkspacePermission } from '@/shared/auth/workspace-permissions';
import { useTenantStore } from '@/stores/tenant-store';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from '@/lib/toast';

const SETTINGS_KEY = 'audit-log-settings';

export function AuditLogSettings() {
  const queryClient = useQueryClient();
  const tenant = useTenantStore((state) => state.selectedTenantSlug);
  const permissions = useWorkspacePermissions();
  const canManage = hasWorkspacePermission(permissions.data, 'audit-log:manage');
  const settingsQuery = useQuery({
    queryKey: [SETTINGS_KEY, tenant],
    queryFn: getAuditLogSettings,
    enabled: Boolean(tenant) && hasWorkspacePermission(permissions.data, 'audit-log:read'),
  });
  const [saving, setSaving] = useState(false);
  const settings = settingsQuery.data;

  async function save(next: { enabled: boolean; retentionDays: number }) {
    setSaving(true);
    try {
      const updated = await updateAuditLogSettings(next);
      queryClient.setQueryData([SETTINGS_KEY, tenant], updated);
      toast.success(next.enabled ? '已启用审计日志' : '已停用审计日志');
    } catch (error) {
      toast.error(getErrorMessage(error, '更新审计日志设置失败'));
    } finally {
      setSaving(false);
    }
  }

  if (settingsQuery.isLoading) return <div className="h-40 animate-pulse rounded-xl bg-slate-100" />;
  if (settingsQuery.isError || !settings) {
    return <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{getErrorMessage(settingsQuery.error, '读取审计日志设置失败')}</div>;
  }
  const enabled = settings.enabled ?? false;
  const retentionDays = settings.retentionDays ?? 180;
  const recordCount = settings.recordCount ?? 0;

  return <div className="space-y-6">
    <SectionHeader title="审计日志" description="按工作空间独立启用操作留痕，并设置日志保留期限。启用后记录控制台和开放 API 的写入操作。" />
    <SectionCard title="工作空间审计设置">
      <SectionRow label="作用工作空间" description="设置仅影响当前工作空间，日志也按工作空间隔离。">
        <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
          {settings.workspaceName}
          <code className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-600">{settings.workspaceSlug}</code>
        </div>
      </SectionRow>
      <SectionRow label="启用审计日志" description="开启后记录新增、编辑、删除、运行、发布、启停等写操作。停用期间不记录其他操作，但启停设置本身始终留痕。">
        <div className="flex items-center gap-2">
          <Badge tone={enabled ? 'success' : 'neutral'}>{enabled ? '已启用' : '未启用'}</Badge>
          <Toggle checked={enabled} disabled={!canManage || saving} onChange={(nextEnabled) => void save({ enabled: nextEnabled, retentionDays })} />
        </div>
      </SectionRow>
      <SectionRow label="日志保留期" description={`已记录 ${recordCount.toLocaleString()} 条。超过保留期限的记录每天自动清理。`}>
        <div className="w-36">
          <SelectField
            label="保留天数"
            value={String(retentionDays)}
            disabled={!canManage || saving}
            onValueChange={(value) => void save({ enabled, retentionDays: Number(value) })}
            options={Array.from(new Set([30, 90, 180, 365, 730, 1825, 3650, retentionDays])).sort((a, b) => a - b).map((days) => ({ label: `${days} 天`, value: String(days) }))}
          />
        </div>
      </SectionRow>
    </SectionCard>
    {!canManage ? <p className="text-xs text-muted-foreground">你可以查看设置；如需启停审计日志或调整保留期，请联系工作空间管理员。</p> : null}
  </div>;
}
