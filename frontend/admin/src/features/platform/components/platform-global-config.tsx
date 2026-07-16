'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Paintbrush, RotateCcw, Save } from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_PLATFORM_BRANDING,
  getPlatformSettings,
  normalizePlatformSettings,
  platformSettingsQueryKey,
  writeCachedPlatformSettings,
  updatePlatformSettings,
} from '../lib/platform-settings';
import { PlatformBrandMark } from './platform-brand-mark';
import { getErrorMessage } from '@/lib/error-message';
import { Button, Field, SectionCard, SectionHeader } from '@/components/ui';

export function PlatformGlobalConfig() {
  const settingsQuery = useQuery({
    queryKey: platformSettingsQueryKey,
    queryFn: getPlatformSettings,
  });
  const settings = useMemo(() => normalizePlatformSettings(settingsQuery.data), [settingsQuery.data]);
  const formKey = `${settings.platformName}\n${settings.platformTagline}\n${settings.logoUrl}`;

  return <PlatformGlobalConfigForm key={formKey} initialSettings={settings} loading={settingsQuery.isLoading} />;
}

function PlatformGlobalConfigForm({
  initialSettings,
  loading,
}: {
  initialSettings: ReturnType<typeof normalizePlatformSettings>;
  loading: boolean;
}) {
  const queryClient = useQueryClient();
  const [platformName, setPlatformName] = useState(initialSettings.platformName);
  const [platformTagline, setPlatformTagline] = useState(initialSettings.platformTagline);
  const [logoUrl, setLogoUrl] = useState(initialSettings.logoUrl);

  const saveMutation = useMutation({
    mutationFn: updatePlatformSettings,
    onSuccess: (data) => {
      queryClient.setQueryData(platformSettingsQueryKey, data);
      writeCachedPlatformSettings(data);
      toast.success('品牌外观已更新');
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, '品牌外观更新失败'));
    },
  });

  const trimmedName = platformName.trim();
  const trimmedTagline = platformTagline.trim();
  const trimmedLogoUrl = logoUrl.trim();
  const canSave = Boolean(trimmedName && trimmedTagline) && !saveMutation.isPending;

  function resetDefaults() {
    setPlatformName(DEFAULT_PLATFORM_BRANDING.platformName);
    setPlatformTagline(DEFAULT_PLATFORM_BRANDING.platformTagline);
    setLogoUrl(DEFAULT_PLATFORM_BRANDING.logoUrl);
  }

  function handleSave() {
    if (!canSave) return;
    saveMutation.mutate({
      platformName: trimmedName,
      platformTagline: trimmedTagline,
      logoUrl: trimmedLogoUrl,
    });
  }

  return (
    <div className="space-y-5">
      <SectionHeader
        title="全局配置"
        description="调整平台名称、副标题和 Logo，登录页与顶部导航会同步展示。"
        action={
          <>
            <Button variant="secondary" onClick={resetDefaults} disabled={saveMutation.isPending}>
              <RotateCcw className="h-4 w-4" />
              恢复默认
            </Button>
            <Button onClick={handleSave} disabled={!canSave}>
              <Save className="h-4 w-4" />
              {saveMutation.isPending ? '保存中...' : '保存'}
            </Button>
          </>
        }
      />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <SectionCard title="品牌外观">
          <div className="grid gap-4 p-5">
            <Field
              label="平台名称"
              required
              value={platformName}
              maxLength={128}
              placeholder="RayFlow"
              disabled={loading}
              onChange={(event) => setPlatformName(event.target.value)}
            />
            <Field
              label="平台副标题"
              required
              value={platformTagline}
              maxLength={256}
              placeholder="数据开发治理平台"
              disabled={loading}
              onChange={(event) => setPlatformTagline(event.target.value)}
            />
            <Field
              label="Logo URL"
              value={logoUrl}
              maxLength={1024}
              placeholder="/logo.svg 或 https://example.com/logo.png"
              hint="留空时使用 RayFlow 默认图标；支持站内绝对路径、HTTP 或 HTTPS 地址。"
              disabled={loading}
              onChange={(event) => setLogoUrl(event.target.value)}
            />
          </div>
        </SectionCard>

        <SectionCard title="预览">
          <div className="p-5">
            <div className="rounded-lg border border-border-subtle bg-slate-950 p-5 text-white">
              <div className="flex items-center gap-3">
                <PlatformBrandMark
                  className="h-11 w-11 shrink-0"
                  iconClassName="h-5 w-5 text-white"
                  logoUrl={trimmedLogoUrl}
                  platformName={trimmedName || 'RayFlow'}
                />
                <div className="min-w-0">
                  <div className="truncate text-base font-bold tracking-tight">{trimmedName || 'RayFlow'}</div>
                  <div className="mt-1 truncate text-[11px] font-bold text-slate-400">
                    {trimmedTagline || '数据开发治理平台'}
                  </div>
                </div>
              </div>
              <div className="mt-8 flex items-center gap-2 text-xs font-semibold text-slate-300">
                <Paintbrush className="h-4 w-4 text-primary" />
                登录页和顶部导航将使用这组品牌信息。
              </div>
            </div>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
