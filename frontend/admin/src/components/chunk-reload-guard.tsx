'use client';

import { useEffect } from 'react';
import { isChunkLoadError } from '@/lib/chunk-load-error';

const RELOAD_ATTEMPT_KEY = 'rayflow:chunk-reload-attempt';
const RELOAD_COOLDOWN_MS = 60_000;
const STABLE_PAGE_MS = 10_000;

export function ChunkReloadGuard() {
  useEffect(() => {
    const reloadOnce = (reason: unknown) => {
      if (!isChunkLoadError(reason)) return;
      const lastAttempt = Number(window.sessionStorage.getItem(RELOAD_ATTEMPT_KEY) ?? 0);
      if (Date.now() - lastAttempt < RELOAD_COOLDOWN_MS) return;
      window.sessionStorage.setItem(RELOAD_ATTEMPT_KEY, String(Date.now()));
      window.location.reload();
    };

    const handleError = (event: ErrorEvent) => reloadOnce(event.error ?? event.message);
    const handleRejection = (event: PromiseRejectionEvent) => reloadOnce(event.reason);
    const stableTimer = window.setTimeout(() => {
      window.sessionStorage.removeItem(RELOAD_ATTEMPT_KEY);
    }, STABLE_PAGE_MS);

    window.addEventListener('error', handleError);
    window.addEventListener('unhandledrejection', handleRejection);
    return () => {
      window.clearTimeout(stableTimer);
      window.removeEventListener('error', handleError);
      window.removeEventListener('unhandledrejection', handleRejection);
    };
  }, []);

  return null;
}
