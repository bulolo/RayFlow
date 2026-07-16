import { customFetch } from '@/shared/api/client';

export const DEFAULT_PLATFORM_BRANDING = {
  platformName: 'RayFlow',
  platformTagline: '数据开发治理平台',
  logoUrl: '',
} as const;

export const platformSettingsQueryKey = ['platform-settings'] as const;
export const PLATFORM_BRANDING_STORAGE_KEY = 'rayflow.platformBranding';

export interface PlatformSettings {
  platformName: string;
  platformTagline: string;
  logoUrl: string;
  updatedAt?: string;
}

export interface PlatformSettingsRequest {
  platformName: string;
  platformTagline: string;
  logoUrl?: string;
}

export function normalizePlatformSettings(settings?: Partial<PlatformSettings> | null): PlatformSettings {
  return {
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
    const settings = normalizePlatformSettings(JSON.parse(raw) as Partial<PlatformSettings>);
    if (
      settings.platformName === DEFAULT_PLATFORM_BRANDING.platformName &&
      settings.platformTagline === DEFAULT_PLATFORM_BRANDING.platformTagline &&
      settings.logoUrl === DEFAULT_PLATFORM_BRANDING.logoUrl
    ) {
      return undefined;
    }
    return settings;
  } catch {
    return undefined;
  }
}

export function writeCachedPlatformSettings(settings: PlatformSettings) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(PLATFORM_BRANDING_STORAGE_KEY, JSON.stringify(normalizePlatformSettings(settings)));
}

export function getPlatformSettings() {
  return customFetch<PlatformSettings>('/api/platform/settings');
}

export function updatePlatformSettings(data: PlatformSettingsRequest) {
  return customFetch<PlatformSettings>('/api/platform/settings', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}
