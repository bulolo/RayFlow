'use client';

import { useState } from 'react';
import type { RightPanelTab } from '@/features/development/components/panel-rails';
import { startHorizontalPanelResize, usePersistedPanelWidth } from '@/hooks/use-persisted-panel-width';

const SIDEBAR_WIDTH_STORAGE_KEY = 'rayflow.development.sidebar-width';
const SETTINGS_WIDTH_STORAGE_KEY = 'rayflow.development.settings-width';
const DEFAULT_SIDEBAR_WIDTH = 300;
const MIN_SIDEBAR_WIDTH = 300;
const MAX_SIDEBAR_WIDTH = 480;
const DEFAULT_SETTINGS_WIDTH = 560;
const MIN_SETTINGS_WIDTH = 440;
const MAX_SETTINGS_WIDTH = 860;

export function useDevelopmentLayoutState() {
  const [previewHeight, setPreviewHeight] = useState(36);
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('config');
  const [settingsCollapsed, setSettingsCollapsed] = useState(false);
  const [settingsWidth, setSettingsWidth] = usePersistedPanelWidth(
    SETTINGS_WIDTH_STORAGE_KEY,
    DEFAULT_SETTINGS_WIDTH,
    MIN_SETTINGS_WIDTH,
    MAX_SETTINGS_WIDTH,
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = usePersistedPanelWidth(
    SIDEBAR_WIDTH_STORAGE_KEY,
    DEFAULT_SIDEBAR_WIDTH,
    MIN_SIDEBAR_WIDTH,
    MAX_SIDEBAR_WIDTH,
  );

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
    startHorizontalPanelResize(event, sidebarWidth, setSidebarWidth, {
      min: MIN_SIDEBAR_WIDTH,
      max: MAX_SIDEBAR_WIDTH,
    });
  }

  function startSettingsResize(event: React.MouseEvent) {
    startHorizontalPanelResize(event, settingsWidth, setSettingsWidth, {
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
