'use client';

import { useEffect, useRef, useState } from 'react';
import type { RightPanelTab } from '@/features/development/components/panel-rails';

const SIDEBAR_WIDTH_STORAGE_KEY = 'rayflow.development.sidebar-width';
const SETTINGS_WIDTH_STORAGE_KEY = 'rayflow.development.settings-width';
const DEFAULT_SIDEBAR_WIDTH = 300;
const MIN_SIDEBAR_WIDTH = 300;
const MAX_SIDEBAR_WIDTH = 480;
const DEFAULT_SETTINGS_WIDTH = 560;
const MIN_SETTINGS_WIDTH = 440;
const MAX_SETTINGS_WIDTH = 860;

function clampWidth(width: number, min: number, max: number) {
  return Math.min(max, Math.max(min, width));
}

function usePersistedWidth(storageKey: string, defaultWidth: number, min: number, max: number) {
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

export function useDevelopmentLayoutState() {
  const [previewHeight, setPreviewHeight] = useState(36);
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('config');
  const [settingsCollapsed, setSettingsCollapsed] = useState(false);
  const [settingsWidth, setSettingsWidth] = usePersistedWidth(
    SETTINGS_WIDTH_STORAGE_KEY,
    DEFAULT_SETTINGS_WIDTH,
    MIN_SETTINGS_WIDTH,
    MAX_SETTINGS_WIDTH,
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = usePersistedWidth(
    SIDEBAR_WIDTH_STORAGE_KEY,
    DEFAULT_SIDEBAR_WIDTH,
    MIN_SIDEBAR_WIDTH,
    MAX_SIDEBAR_WIDTH,
  );

  function startHorizontalResize(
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
      onResize(Math.min(options.max, Math.max(options.min, currentWidth + delta)));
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

  function startVerticalResize(event: React.MouseEvent) {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = previewHeight;
    const handleMove = (moveEvent: MouseEvent) => {
      setPreviewHeight(Math.min(420, Math.max(36, startHeight + startY - moveEvent.clientY)));
    };
    const handleUp = () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  }

  function startSidebarResize(event: React.MouseEvent) {
    startHorizontalResize(event, sidebarWidth, setSidebarWidth, {
      min: MIN_SIDEBAR_WIDTH,
      max: MAX_SIDEBAR_WIDTH,
    });
  }

  function startSettingsResize(event: React.MouseEvent) {
    startHorizontalResize(event, settingsWidth, setSettingsWidth, {
      direction: 'left',
      min: MIN_SETTINGS_WIDTH,
      max: MAX_SETTINGS_WIDTH,
    });
  }

  function toggleSettingsPanel() {
    setSettingsCollapsed((prev) => !prev);
  }

  function toggleSidebar() {
    setSidebarCollapsed((prev) => !prev);
  }

  return {
    previewHeight,
    rightPanelTab,
    settingsCollapsed,
    settingsWidth,
    setPreviewHeight,
    setRightPanelTab,
    setSidebarCollapsed,
    sidebarCollapsed,
    sidebarWidth,
    startSettingsResize,
    startSidebarResize,
    startVerticalResize,
    toggleSettingsPanel,
    toggleSidebar,
  };
}
