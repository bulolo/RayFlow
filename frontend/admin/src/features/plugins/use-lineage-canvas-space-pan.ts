'use client';

import { useEffect, useState } from 'react';

export const LINEAGE_ZOOM_MIN = 0.1;
export const LINEAGE_ZOOM_MAX = 2;
export const LINEAGE_ZOOM_STEP = 0.1;
export const LINEAGE_FIT_ZOOM_MAX = 1.5;
export const LINEAGE_PAN_SPEED = 1;

export function clampLineageZoom(zoom: number) {
  return Math.max(LINEAGE_ZOOM_MIN, Math.min(LINEAGE_ZOOM_MAX, Math.round(zoom * 100) / 100));
}

export function lineageWheelZoom(zoom: number, deltaY: number) {
  return clampLineageZoom(zoom + (deltaY < 0 ? LINEAGE_ZOOM_STEP : -LINEAGE_ZOOM_STEP));
}

export function useLineageCanvasSpacePan(enabled = true) {
  const [spacePanActive, setSpacePanActive] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!enabled || event.code !== 'Space' || event.repeat) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const isInteractiveTarget = Boolean(target?.closest('input, textarea, select, button, a, [role="button"], [contenteditable="true"]'));
      if (isInteractiveTarget) return;
      event.preventDefault();
      setSpacePanActive(true);
    };
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpacePanActive(false);
    };
    const handleWindowBlur = () => setSpacePanActive(false);

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [enabled]);

  return enabled && spacePanActive;
}
