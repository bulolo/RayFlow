'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { DevelopmentWorkspace } from '@/features/development';
import type { LeftPanelTab } from '@/features/development/components/panel-rails';
import { DEVELOPMENT_VIEW_MODE_KEY, normalizeViewMode, type DevelopmentViewMode } from '@/features/development/lib/view-mode';
import { useTenantStore } from '@/stores/tenant-store';

function isEditableShortcutTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  return tagName === 'input' || tagName === 'textarea' || tagName === 'select' || target.isContentEditable;
}

function normalizeJobId(value: string | null) {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

function normalizeLeftPanelTab(value: string | null): LeftPanelTab {
  return value === 'variables' ? value : 'jobs';
}

function lastDevelopmentJobStorageKey(tenantSlug: string | null) {
  return `rayflow_development_last_job:${tenantSlug || 'default'}`;
}

function readLastDevelopmentJobId(tenantSlug: string | null) {
  if (typeof window === 'undefined') return null;
  return normalizeJobId(window.localStorage.getItem(lastDevelopmentJobStorageKey(tenantSlug)));
}

function persistViewMode(mode: DevelopmentViewMode) {
  window.localStorage.setItem(DEVELOPMENT_VIEW_MODE_KEY, mode);
  window.dispatchEvent(new Event(DEVELOPMENT_VIEW_MODE_KEY));
}

function readStoredViewMode(): DevelopmentViewMode {
  return normalizeViewMode(window.localStorage.getItem(DEVELOPMENT_VIEW_MODE_KEY)) ?? 'ops';
}

function getServerStoredViewMode(): DevelopmentViewMode {
  return 'ops';
}

function subscribeStoredViewMode(onStoreChange: () => void) {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === DEVELOPMENT_VIEW_MODE_KEY) onStoreChange();
  };
  window.addEventListener('storage', handleStorage);
  window.addEventListener(DEVELOPMENT_VIEW_MODE_KEY, onStoreChange);
  return () => {
    window.removeEventListener('storage', handleStorage);
    window.removeEventListener(DEVELOPMENT_VIEW_MODE_KEY, onStoreChange);
  };
}

export function DevelopmentPageClient() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlViewMode = normalizeViewMode(searchParams.get('view'));
  const leftPanelTab = normalizeLeftPanelTab(searchParams.get('panel'));
  const storedViewMode = useSyncExternalStore(subscribeStoredViewMode, readStoredViewMode, getServerStoredViewMode);
  const viewMode = urlViewMode ?? storedViewMode;
  const selectedTenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const urlJobId = normalizeJobId(searchParams.get('jobId'));
  const previousTenantSlugRef = useRef<string | null>(null);
  const selectedJobId = urlJobId ?? readLastDevelopmentJobId(selectedTenantSlug);

  const updateViewModeUrl = useCallback((mode: DevelopmentViewMode) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('view', mode);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [pathname, router, searchParams]);

  const updateSelectedJobUrl = useCallback((jobId: number | null) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('view', 'develop');
    if (jobId) {
      params.set('jobId', String(jobId));
    } else {
      params.delete('jobId');
    }
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [pathname, router, searchParams]);

  const updateLeftPanelTabUrl = useCallback((tab: LeftPanelTab) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('view', 'develop');
    params.set('panel', tab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [pathname, router, searchParams]);

  const handleViewModeChange = useCallback((mode: DevelopmentViewMode) => {
    if (mode === viewMode) return;
    persistViewMode(mode);
    updateViewModeUrl(mode);
  }, [updateViewModeUrl, viewMode]);

  const handleSelectedJobChange = useCallback((jobId: number | null) => {
    const storageKey = lastDevelopmentJobStorageKey(selectedTenantSlug);
    if (jobId) {
      window.localStorage.setItem(storageKey, String(jobId));
    } else {
      window.localStorage.removeItem(storageKey);
    }
    updateSelectedJobUrl(jobId);
  }, [selectedTenantSlug, updateSelectedJobUrl]);

  useEffect(() => {
    if (!selectedTenantSlug) return;
    const previousTenantSlug = previousTenantSlugRef.current;
    previousTenantSlugRef.current = selectedTenantSlug;
    if (previousTenantSlug && previousTenantSlug !== selectedTenantSlug && selectedJobId) {
      updateSelectedJobUrl(null);
    }
  }, [selectedJobId, selectedTenantSlug, updateSelectedJobUrl]);

  useEffect(() => {
    const handleViewModeShortcut = (event: KeyboardEvent) => {
      if (!event.shiftKey || event.metaKey || event.ctrlKey || event.altKey || event.isComposing || isEditableShortcutTarget(event.target)) {
        return;
      }

      const key = event.key.toLowerCase();
      if (key === 'v') {
        event.preventDefault();
        handleViewModeChange(viewMode === 'develop' ? 'ops' : 'develop');
      }
    };

    window.addEventListener('keydown', handleViewModeShortcut);
    return () => window.removeEventListener('keydown', handleViewModeShortcut);
  }, [handleViewModeChange, viewMode]);

  return (
    <main className="min-h-0 overflow-y-auto px-6 py-5 lg:px-8 animate-in fade-in-50 duration-200">
      <DevelopmentWorkspace
        key={selectedTenantSlug ?? 'no-tenant'}
        selectedJobId={selectedJobId}
        leftPanelTab={leftPanelTab}
        viewMode={viewMode}
        onLeftPanelTabChange={updateLeftPanelTabUrl}
        onSelectedJobChange={handleSelectedJobChange}
        onViewModeChange={handleViewModeChange}
      />
    </main>
  );
}
