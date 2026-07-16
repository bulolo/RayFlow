import { customFetch } from '@/shared/api/client';

export const DEFAULT_PLATFORM_BRANDING = {
  hideOpenSourceInfo: false,
  platformName: 'RayFlow',
  platformTagline: '数据开发治理平台',
  logoUrl: '',
} as const;

export const platformSettingsQueryKey = ['platform-settings'] as const;
export const PLATFORM_BRANDING_STORAGE_KEY = 'rayflow.platformBranding';

export interface PlatformSettings {
  hideOpenSourceInfo: boolean;
  platformName: string;
  platformTagline: string;
  logoUrl: string;
  updatedAt?: string;
}

export interface PlatformSettingsRequest {
  hideOpenSourceInfo?: boolean;
  platformName: string;
  platformTagline: string;
  logoUrl?: string;
}

let cachedPlatformSettingsRaw: string | null = null;
let cachedPlatformSettingsSnapshot: PlatformSettings | undefined;
const platformBrandingListeners = new Set<() => void>();

export function normalizePlatformSettings(settings?: Partial<PlatformSettings> | null): PlatformSettings {
  return {
    hideOpenSourceInfo: Boolean(settings?.hideOpenSourceInfo),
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
  return customFetch<PlatformSettings>('/api/platform/settings');
}

export function updatePlatformSettings(data: PlatformSettingsRequest) {
  return customFetch<PlatformSettings>('/api/platform/settings', {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}
