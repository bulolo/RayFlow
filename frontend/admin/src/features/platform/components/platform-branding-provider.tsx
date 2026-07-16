'use client';

import { createContext, type ReactNode, useContext, useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getPlatformSettings,
  normalizePlatformSettings,
  platformSettingsQueryKey,
  readCachedPlatformSettings,
  writeCachedPlatformSettings,
  type PlatformSettings,
} from '../lib/platform-settings';

interface PlatformBrandingContextValue extends PlatformSettings {
  loading: boolean;
}

const PlatformBrandingContext = createContext<PlatformBrandingContextValue>({
  ...normalizePlatformSettings(),
  loading: true,
});

export function PlatformBrandingProvider({ children }: { children: ReactNode }) {
  const settingsQuery = useQuery({
    queryKey: platformSettingsQueryKey,
    queryFn: getPlatformSettings,
    initialData: readCachedPlatformSettings,
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const value = useMemo<PlatformBrandingContextValue>(() => {
    const settings = normalizePlatformSettings(settingsQuery.data);
    return {
      ...settings,
      loading: !settingsQuery.data,
    };
  }, [settingsQuery.data]);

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
