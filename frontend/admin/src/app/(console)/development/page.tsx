'use client';

import { useSyncExternalStore } from 'react';
import { DevelopmentWorkspace } from '@/features/development/components/development-workspace';
import type { DevelopmentViewMode } from '@/features/development/components/panel-rails';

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

export default function DevelopmentPage() {
  const viewMode = useSyncExternalStore(subscribeViewMode, getViewModeSnapshot, getServerViewModeSnapshot);

  function handleViewModeChange(mode: DevelopmentViewMode) {
    window.localStorage.setItem(DEVELOPMENT_VIEW_MODE_KEY, mode);
    window.dispatchEvent(new Event(DEVELOPMENT_VIEW_MODE_EVENT));
  }

  return (
    <main className="min-h-0 overflow-y-auto px-6 py-4 lg:px-8 animate-in fade-in-50 duration-200">
      <DevelopmentWorkspace viewMode={viewMode} onViewModeChange={handleViewModeChange} />
    </main>
  );
}
