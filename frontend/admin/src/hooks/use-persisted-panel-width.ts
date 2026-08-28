'use client';

import { useEffect, useRef, useState } from 'react';
import type React from 'react';

function clampWidth(width: number, min: number, max: number) {
  return Math.min(max, Math.max(min, width));
}

export function usePersistedPanelWidth(storageKey: string, defaultWidth: number, min: number, max: number) {
  const [width, setWidth] = useState(defaultWidth);
  const loaded = useRef(false);

  useEffect(() => {
    let restoreTimer: number | undefined;
    try {
      const storedWidth = Number.parseInt(window.localStorage.getItem(storageKey) ?? '', 10);
      if (Number.isFinite(storedWidth)) {
        restoreTimer = window.setTimeout(() => setWidth(clampWidth(storedWidth, min, max)), 0);
      }
    } catch {
      // Keep the default width when storage is unavailable or contains invalid data.
    } finally {
      loaded.current = true;
    }
    return () => {
      if (restoreTimer !== undefined) window.clearTimeout(restoreTimer);
    };
  }, [max, min, storageKey]);

  useEffect(() => {
    if (!loaded.current) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(storageKey, String(clampWidth(width, min, max)));
      } catch {
        // Layout resizing must continue to work when storage is unavailable.
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [max, min, storageKey, width]);

  return [width, setWidth] as const;
}

export function startHorizontalPanelResize(
  event: React.MouseEvent,
  currentWidth: number,
  onResize: (width: number) => void,
  options: { direction?: 'left' | 'right'; max: number; min: number },
) {
  event.preventDefault();
  const startX = event.clientX;
  const direction = options.direction ?? 'right';
  const handleMove = (moveEvent: MouseEvent) => {
    const delta = direction === 'right' ? moveEvent.clientX - startX : startX - moveEvent.clientX;
    onResize(clampWidth(currentWidth + delta, options.min, options.max));
  };
  const handleUp = () => {
    window.removeEventListener('mousemove', handleMove);
    window.removeEventListener('mouseup', handleUp);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  };
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
  window.addEventListener('mousemove', handleMove);
  window.addEventListener('mouseup', handleUp);
}
