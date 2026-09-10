'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LockKeyhole, Paintbrush, RotateCcw, Save } from 'lucide-react';
import { toast } from 'sonner';
import {
  DEFAULT_PLATFORM_BRANDING,
  getPlatformSettings,
  normalizeBuildkitImage,
  normalizePlatformSettings,
  validateBuildkitImage,
  platformSettingsQueryKey,
  writeCachedPlatformSettings,
  updatePlatformSettings,
} from '@/shared/platform/platform-settings';
import { PlatformBrandMark } from '@/shared/platform/brand-mark';
import { getErrorMessage } from '@/lib/error-message';
import { Button, Field, SectionCard, SectionHeader, SectionRow, Toggle } from '@/components/ui';
import { useGetPlatformSystemInfo } from '@/shared/api';

export function PlatformGlobalConfig() {
  const systemInfo = useGetPlatformSystemInfo({ query: { staleTime: 30_000 } });
  const settingsQuery = useQuery({
    queryKey: platformSettingsQueryKey,
    queryFn: getPlatformSettings,
  });
  const settings = useMemo(() => normalizePlatformSettings(settingsQuery.data), [settingsQuery.data]);
  const formKey = `${settings.platformName}\n${settings.platformTagline}\n${settings.logoUrl}\n${settings.buildkitImage}`;

  const enabled = systemInfo.data?.system?.licenseFeatures?.includes('platform_branding');
  return <div className="space-y-4">
    {systemInfo.data && !enabled ? <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900"><LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" /><div><div className="text-sm font-bold">品牌外观需要企业版授权</div><div className="mt-1 text-xs leading-5 text-amber-800">上传有效授权后才能修改平台品牌外观。</div></div></div> : null}
    <PlatformGlobalConfigForm key={formKey} initialSettings={settings} loading={settingsQuery.isLoading} />
  </div>;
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
  const [hideOpenSourceInfo, setHideOpenSourceInfo] = useState(initialSettings.hideOpenSourceInfo);
  const [buildkitImage, setBuildkitImage] = useState(initialSettings.buildkitImage);

  function syncDraftVisibility(nextHideOpenSourceInfo: boolean) {
    const draftSettings = normalizePlatformSettings({
      hideOpenSourceInfo: nextHideOpenSourceInfo,
      buildkitImage,
      logoUrl,
      platformName,
      platformTagline,
    });
    queryClient.setQueryData(platformSettingsQueryKey, draftSettings);
    writeCachedPlatformSettings(draftSettings);
  }

  const saveMutation = useMutation({
    mutationFn: updatePlatformSettings,
    onSuccess: (data, variables) => {
      const savedSettings = normalizePlatformSettings({
        ...data,
        hideOpenSourceInfo: variables.hideOpenSourceInfo,
      });
      queryClient.setQueryData(platformSettingsQueryKey, savedSettings);
      writeCachedPlatformSettings(savedSettings);
      toast.success('品牌外观已更新');
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, '品牌外观更新失败'));
    },
  });

  const trimmedName = platformName.trim();
  const trimmedTagline = platformTagline.trim();
  const trimmedLogoUrl = logoUrl.trim();
  const trimmedBuildkitImage = normalizeBuildkitImage(buildkitImage);
  const buildkitImageError = validateBuildkitImage(buildkitImage);
  const canSave = Boolean(trimmedName && trimmedTagline && !buildkitImageError) && !saveMutation.isPending;

  function resetDefaults() {
    setPlatformName(DEFAULT_PLATFORM_BRANDING.platformName);
    setPlatformTagline(DEFAULT_PLATFORM_BRANDING.platformTagline);
    setLogoUrl(DEFAULT_PLATFORM_BRANDING.logoUrl);
    setHideOpenSourceInfo(DEFAULT_PLATFORM_BRANDING.hideOpenSourceInfo);
    setBuildkitImage(DEFAULT_PLATFORM_BRANDING.buildkitImage);
  }

  function handleSave() {
    if (!canSave) return;
    saveMutation.mutate({
      platformName: trimmedName,
      platformTagline: trimmedTagline,
      logoUrl: trimmedLogoUrl,
      hideOpenSourceInfo,
      buildkitImage: trimmedBuildkitImage,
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

      <div className="grid gap-5">
        <SectionCard title="品牌外观">
          <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="grid gap-4">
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
            <div>
              <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">预览</div>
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
          </div>
        </SectionCard>

        <SectionCard title="镜像构建">
          <div className="grid gap-4 p-5">
            <Field
              label="BuildKit 镜像"
              value={buildkitImage}
              maxLength={512}
              placeholder="https://ccr.ccs.tencentyun.com/rayflow/buildkit:buildx-stable-1"
              hint={buildkitImageError || '用于 docker buildx 启动 BuildKit；必须显式填写 https:// 或 http://。HTTP 私有仓库请填写 http://registry/ns/buildkit:tag，Worker 会自动按 insecure registry 处理。'}
              disabled={loading}
              onChange={(event) => setBuildkitImage(event.target.value)}
            />
          </div>
        </SectionCard>

        <SectionCard title="展示控制">
            <SectionRow
              label="隐藏开源/版权信息"
              description="开启后，将不会展示 GitHub 链接、官方文档链接等开源与版权入口；版本号和授权状态仍会正常展示。"
            >
              <Toggle
                checked={hideOpenSourceInfo}
                onChange={(checked) => {
                  setHideOpenSourceInfo(checked);
                  syncDraftVisibility(checked);
                }}
                disabled={loading || saveMutation.isPending}
              />
            </SectionRow>
        </SectionCard>
      </div>
    </div>
  );
}
