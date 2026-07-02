'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { DevelopmentWorkspace, type DevelopmentViewMode } from '@/features/development';

const DEVELOPMENT_VIEW_MODE_KEY = 'rayflow_development_view_mode';
const DEVELOPMENT_VIEW_MODE_EVENT = 'rayflow_development_view_mode_change';

function subscribeViewMode(onStoreChange: () => void) {
  window.addEventListener('storage', onStoreChange);
  window.addEventListener(DEVELOPMENT_VIEW_MODE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStoreChange);
    window.removeEventListener(DEVELOPMENT_VIEW_MODE_EVENT, onStoreChange);
  };
}

function getViewModeSnapshot(): DevelopmentViewMode {
  return window.localStorage.getItem(DEVELOPMENT_VIEW_MODE_KEY) === 'ops' ? 'ops' : 'develop';
}

function getServerViewModeSnapshot(): DevelopmentViewMode {
  return 'develop';
}

function isEditableShortcutTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  return tagName === 'input' || tagName === 'textarea' || tagName === 'select' || target.isContentEditable;
}

export default function DevelopmentPage() {
  const viewMode = useSyncExternalStore(subscribeViewMode, getViewModeSnapshot, getServerViewModeSnapshot);

  const handleViewModeChange = useCallback((mode: DevelopmentViewMode) => {
    if (mode === viewMode) return;
    window.localStorage.setItem(DEVELOPMENT_VIEW_MODE_KEY, mode);
    window.dispatchEvent(new Event(DEVELOPMENT_VIEW_MODE_EVENT));
  }, [viewMode]);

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
    <main className="min-h-0 overflow-y-auto px-6 py-4 lg:px-8 animate-in fade-in-50 duration-200">
      <DevelopmentWorkspace viewMode={viewMode} onViewModeChange={handleViewModeChange} />
    </main>
  );
}
