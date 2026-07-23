import {
  getPlatformSettings as fetchPlatformSettings,
  updatePlatformSettings as savePlatformSettings,
  type PlatformSettingsRequest,
  type PlatformSettingsResponse,
} from '@/shared/api';

export const DEFAULT_PLATFORM_BRANDING = {
  buildkitImage: 'https://ccr.ccs.tencentyun.com/rayflow/buildkit:buildx-stable-1',
  hideOpenSourceInfo: false,
  platformName: 'RayFlow',
  platformTagline: '数据开发治理平台',
  logoUrl: '',
} as const;

export const platformSettingsQueryKey = ['platform-settings'] as const;
export const PLATFORM_BRANDING_STORAGE_KEY = 'rayflow.platformBranding';

export function normalizeBuildkitImage(value?: string | null) {
  const trimmed = value?.trim() || '';
  if (!trimmed) return DEFAULT_PLATFORM_BRANDING.buildkitImage;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export function validateBuildkitImage(value?: string | null) {
  const trimmed = value?.trim() || '';
  if (!trimmed) return 'BuildKit 镜像不能为空';
  if (!/^https?:\/\//i.test(trimmed)) return 'BuildKit 镜像必须以 http:// 或 https:// 开头';
  const withoutScheme = trimmed.replace(/^https?:\/\//i, '');
  if (!withoutScheme || withoutScheme.includes('/') === false || withoutScheme.endsWith('/')) {
    return 'BuildKit 镜像格式应为 https://registry/namespace/image:tag';
  }
  if (/\s/.test(withoutScheme)) return 'BuildKit 镜像不能包含空白字符';
  const [registry] = withoutScheme.split('/');
  if (!registry || registry.includes(':') && registry.split(':').some((part) => !part)) {
    return 'BuildKit 镜像仓库地址不合法';
  }
  const imageName = withoutScheme.substring(registry.length + 1);
  if (!imageName.includes(':')) return 'BuildKit 镜像必须包含 tag，例如 :buildx-stable-1';
  return '';
}

export type PlatformSettings = PlatformSettingsResponse & {
  hideOpenSourceInfo: boolean;
  buildkitImage: string;
  platformName: string;
  platformTagline: string;
  logoUrl: string;
};

let cachedPlatformSettingsRaw: string | null = null;
let cachedPlatformSettingsSnapshot: PlatformSettings | undefined;
const platformBrandingListeners = new Set<() => void>();

export function normalizePlatformSettings(settings?: Partial<PlatformSettings> | null): PlatformSettings {
  return {
    hideOpenSourceInfo: Boolean(settings?.hideOpenSourceInfo),
    buildkitImage: normalizeBuildkitImage(settings?.buildkitImage),
    platformName: settings?.platformName?.trim() || DEFAULT_PLATFORM_BRANDING.platformName,
    platformTagline: settings?.platformTagline?.trim() || DEFAULT_PLATFORM_BRANDING.platformTagline,
    logoUrl: settings?.logoUrl?.trim() || DEFAULT_PLATFORM_BRANDING.logoUrl,
    updatedAt: settings?.updatedAt,
  };
}

export function readCachedPlatformSettings(): PlatformSettings | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = window.localStorage.getItem(PLATFORM_BRANDING_STORAGE_KEY);
    if (!raw) return undefined;
    if (raw === cachedPlatformSettingsRaw) {
      return cachedPlatformSettingsSnapshot;
    }
    const settings = normalizePlatformSettings(JSON.parse(raw) as Partial<PlatformSettings>);
    cachedPlatformSettingsRaw = raw;
    if (
      settings.platformName === DEFAULT_PLATFORM_BRANDING.platformName &&
      settings.platformTagline === DEFAULT_PLATFORM_BRANDING.platformTagline &&
      settings.logoUrl === DEFAULT_PLATFORM_BRANDING.logoUrl &&
      settings.buildkitImage === DEFAULT_PLATFORM_BRANDING.buildkitImage &&
      settings.hideOpenSourceInfo === DEFAULT_PLATFORM_BRANDING.hideOpenSourceInfo
    ) {
      cachedPlatformSettingsSnapshot = undefined;
      return undefined;
    }
    cachedPlatformSettingsSnapshot = settings;
    return settings;
  } catch {
    cachedPlatformSettingsRaw = null;
    cachedPlatformSettingsSnapshot = undefined;
    return undefined;
  }
}

export function writeCachedPlatformSettings(settings: PlatformSettings) {
  if (typeof window === 'undefined') return;
  const normalized = normalizePlatformSettings(settings);
  const raw = JSON.stringify(normalized);
  cachedPlatformSettingsRaw = raw;
  cachedPlatformSettingsSnapshot = normalized;
  window.localStorage.setItem(PLATFORM_BRANDING_STORAGE_KEY, raw);
  platformBrandingListeners.forEach((listener) => listener());
}

export function subscribeCachedPlatformSettings(listener: () => void) {
  if (typeof window === 'undefined') return () => undefined;
  platformBrandingListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (event.key === PLATFORM_BRANDING_STORAGE_KEY) {
      listener();
    }
  };
  window.addEventListener('storage', handleStorage);
  return () => {
    platformBrandingListeners.delete(listener);
    window.removeEventListener('storage', handleStorage);
  };
}

export function getPlatformSettings() {
  return fetchPlatformSettings().then(normalizePlatformSettings);
}

export function updatePlatformSettings(data: PlatformSettingsRequest) {
  return savePlatformSettings(data).then(normalizePlatformSettings);
}
