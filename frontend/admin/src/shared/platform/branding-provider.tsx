'use client';

import { createContext, type ReactNode, useContext, useEffect, useMemo, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getPlatformSettings,
  normalizePlatformSettings,
  platformSettingsQueryKey,
  readCachedPlatformSettings,
  subscribeCachedPlatformSettings,
  writeCachedPlatformSettings,
  type PlatformSettings,
} from '@/shared/platform/platform-settings';

interface PlatformBrandingContextValue extends PlatformSettings {
  loading: boolean;
}

const PlatformBrandingContext = createContext<PlatformBrandingContextValue>({
  ...normalizePlatformSettings(),
  loading: true,
});

function getServerPlatformBrandingSnapshot() {
  return undefined;
}

export function PlatformBrandingProvider({ children }: { children: ReactNode }) {
  const cachedSettings = useSyncExternalStore(
    subscribeCachedPlatformSettings,
    readCachedPlatformSettings,
    getServerPlatformBrandingSnapshot,
  );

  const settingsQuery = useQuery({
    queryKey: platformSettingsQueryKey,
    queryFn: getPlatformSettings,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const value = useMemo<PlatformBrandingContextValue>(() => {
    const activeSettings = settingsQuery.data ?? cachedSettings;
    const settings = normalizePlatformSettings(activeSettings);
    return {
      ...settings,
      loading: !activeSettings && settingsQuery.isPending,
    };
  }, [cachedSettings, settingsQuery.data, settingsQuery.isPending]);

  useEffect(() => {
    if (settingsQuery.data) {
      writeCachedPlatformSettings(settingsQuery.data);
    }
  }, [settingsQuery.data]);

  return (
    <PlatformBrandingContext.Provider value={value}>
      {children}
    </PlatformBrandingContext.Provider>
  );
}

export function usePlatformBranding() {
  return useContext(PlatformBrandingContext);
}
