'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { DevelopmentWorkspace, type DevelopmentViewMode } from '@/features/development';

const DEVELOPMENT_VIEW_MODE_KEY = 'rayflow_development_view_mode';
const DEVELOPMENT_VIEW_MODE_EVENT = 'rayflow_development_view_mode_change';
const skeletonRows = Array.from({ length: 8 });

function subscribeViewMode(onStoreChange: () => void) {
  window.addEventListener('storage', onStoreChange);
  window.addEventListener(DEVELOPMENT_VIEW_MODE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener('storage', onStoreChange);
    window.removeEventListener(DEVELOPMENT_VIEW_MODE_EVENT, onStoreChange);
  };
}

function getViewModeSnapshot(): DevelopmentViewMode {
  return window.localStorage.getItem(DEVELOPMENT_VIEW_MODE_KEY) === 'develop' ? 'develop' : 'ops';
}

function subscribeViewModeReady(onStoreChange: () => void) {
  const timer = window.setTimeout(onStoreChange, 0);
  return () => window.clearTimeout(timer);
}

function getViewModeReadySnapshot() {
  return true;
}

function getServerViewModeReadySnapshot() {
  return false;
}

function isEditableShortcutTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tagName = target.tagName.toLowerCase();
  return tagName === 'input' || tagName === 'textarea' || tagName === 'select' || target.isContentEditable;
}

function persistViewMode(mode: DevelopmentViewMode) {
  window.localStorage.setItem(DEVELOPMENT_VIEW_MODE_KEY, mode);
  document.cookie = `${DEVELOPMENT_VIEW_MODE_KEY}=${mode}; path=/; max-age=31536000; SameSite=Lax`;
  window.dispatchEvent(new Event(DEVELOPMENT_VIEW_MODE_EVENT));
}

function DevelopmentPageShellSkeleton({ viewMode }: { viewMode: DevelopmentViewMode }) {
  const isOps = viewMode === 'ops';

  return (
    <main className="min-h-0 overflow-y-auto px-6 py-4 lg:px-8">
      <div className="flex h-[calc(100vh-112px)] min-h-[720px] overflow-hidden rounded-lg border border-border-subtle bg-white shadow-card max-lg:h-[760px]">
        <div className="flex w-14 shrink-0 flex-col items-center gap-3 border-r border-slate-200 bg-zinc-50 px-2 py-3">
          <div className="h-8 w-8 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-8 w-8 animate-pulse rounded-lg bg-slate-100" />
          <div className="h-8 w-8 animate-pulse rounded-lg bg-slate-100" />
        </div>
        {isOps ? (
          <section className="min-w-0 flex-1 bg-zinc-50/60 p-4">
            <div className="flex h-12 items-center justify-between border-b border-slate-200 bg-white px-4">
              <div>
                <div className="h-4 w-32 animate-pulse rounded bg-slate-200" />
                <div className="mt-2 h-3 w-56 animate-pulse rounded bg-slate-100" />
              </div>
              <div className="hidden items-center gap-2 sm:flex">
                <div className="h-8 w-20 animate-pulse rounded-md bg-slate-100" />
                <div className="h-8 w-20 animate-pulse rounded-md bg-slate-100" />
              </div>
            </div>
            <div className="mt-4 overflow-hidden rounded-lg border border-border-subtle bg-white">
              <div className="grid h-10 grid-cols-[2fr_1fr_1fr_1fr_1.4fr] items-center gap-4 border-b border-border-subtle bg-slate-50/70 px-5 max-md:grid-cols-[2fr_1fr_1fr]">
                {Array.from({ length: 5 }).map((_, index) => (
                  <div key={index} className={`h-3 animate-pulse rounded bg-slate-200 ${index > 2 ? 'max-md:hidden' : ''}`} />
                ))}
              </div>
              {skeletonRows.map((_, rowIndex) => (
                <div key={rowIndex} className="grid h-14 grid-cols-[2fr_1fr_1fr_1fr_1.4fr] items-center gap-4 border-b border-border-subtle px-5 last:border-b-0 max-md:grid-cols-[2fr_1fr_1fr]">
                  {Array.from({ length: 5 }).map((_, columnIndex) => (
                    <div
                      key={columnIndex}
                      className={`h-3 animate-pulse rounded bg-slate-100 ${columnIndex > 2 ? 'max-md:hidden' : ''}`}
                      style={{ width: `${columnIndex === 0 ? 88 : columnIndex % 2 === 0 ? 64 : 76}%` }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </section>
        ) : (
          <>
            <div className="hidden w-[360px] shrink-0 border-r border-slate-200 bg-white lg:flex lg:flex-col">
              <div className="flex h-14 items-center gap-2 border-b border-slate-200 px-3.5">
                <div className="h-9 flex-1 animate-pulse rounded-lg bg-slate-100" />
                <div className="h-8 w-8 animate-pulse rounded-lg bg-slate-100" />
              </div>
              <div className="min-h-0 flex-1 space-y-2 p-3">
                {skeletonRows.map((_, index) => (
                  <div key={index} className="flex h-10 animate-pulse items-center gap-2 rounded-lg bg-slate-50 px-3">
                    <div className="h-4 w-4 rounded bg-slate-200" />
                    <div className="h-3 flex-1 rounded bg-slate-200" />
                    <div className="h-3 w-10 rounded bg-slate-100" />
                  </div>
                ))}
              </div>
            </div>
            <div className="grid min-w-0 flex-1 grid-cols-1 bg-zinc-50/60 xl:grid-cols-[minmax(0,1fr)_360px]">
              <section className="min-h-0 min-w-0 bg-white p-4">
                <div className="flex h-12 items-center justify-between border-b border-slate-100 pb-3">
                  <div className="h-7 w-52 animate-pulse rounded-md bg-slate-200" />
                  <div className="flex gap-2">
                    <div className="h-8 w-20 animate-pulse rounded-md bg-slate-100" />
                    <div className="h-8 w-20 animate-pulse rounded-md bg-slate-100" />
                  </div>
                </div>
                <div className="mt-5 space-y-3">
                  {skeletonRows.map((_, index) => (
                    <div
                      key={index}
                      className="h-4 animate-pulse rounded bg-slate-100"
                      style={{ width: `${index % 4 === 0 ? 86 : index % 4 === 1 ? 64 : index % 4 === 2 ? 92 : 48}%` }}
                    />
                  ))}
                </div>
              </section>
              <aside className="hidden min-h-0 border-l border-slate-200 bg-white p-4 xl:block">
                <div className="h-6 w-28 animate-pulse rounded bg-slate-200" />
                <div className="mt-5 space-y-3">
                  {Array.from({ length: 5 }).map((_, index) => (
                    <div key={index} className="h-11 animate-pulse rounded-lg bg-slate-50" />
                  ))}
                </div>
              </aside>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

export function DevelopmentPageClient({ initialViewMode }: { initialViewMode: DevelopmentViewMode }) {
  const viewModeReady = useSyncExternalStore(subscribeViewModeReady, getViewModeReadySnapshot, getServerViewModeReadySnapshot);
  const getInitialViewModeSnapshot = useCallback(() => initialViewMode, [initialViewMode]);
  const viewMode = useSyncExternalStore(subscribeViewMode, getViewModeSnapshot, getInitialViewModeSnapshot);

  const handleViewModeChange = useCallback((mode: DevelopmentViewMode) => {
    if (mode === viewMode) return;
    persistViewMode(mode);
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

  if (!viewModeReady) {
    return <DevelopmentPageShellSkeleton viewMode={viewMode} />;
  }

  return (
    <main className="min-h-0 overflow-y-auto px-6 py-4 lg:px-8 animate-in fade-in-50 duration-200">
      <DevelopmentWorkspace viewMode={viewMode} onViewModeChange={handleViewModeChange} />
    </main>
  );
}
