'use client';

import type React from 'react';
import { startHorizontalPanelResize, usePersistedPanelWidth } from '@/hooks/use-persisted-panel-width';

const JOB_SIDEBAR_WIDTH_STORAGE_KEY = 'rayflow.scheduler.job-sidebar-width';
const ORDER_SIDEBAR_WIDTH_STORAGE_KEY = 'rayflow.scheduler.order-sidebar-width';
const DEFAULT_JOB_SIDEBAR_WIDTH = 280;
const MIN_JOB_SIDEBAR_WIDTH = 240;
const MAX_JOB_SIDEBAR_WIDTH = 420;
const DEFAULT_ORDER_SIDEBAR_WIDTH = 288;
const MIN_ORDER_SIDEBAR_WIDTH = 240;
const MAX_ORDER_SIDEBAR_WIDTH = 420;

export function useSchedulerDesignerLayout() {
  const [jobSidebarWidth, setJobSidebarWidth] = usePersistedPanelWidth(
    JOB_SIDEBAR_WIDTH_STORAGE_KEY,
    DEFAULT_JOB_SIDEBAR_WIDTH,
    MIN_JOB_SIDEBAR_WIDTH,
    MAX_JOB_SIDEBAR_WIDTH,
  );
  const [orderSidebarWidth, setOrderSidebarWidth] = usePersistedPanelWidth(
    ORDER_SIDEBAR_WIDTH_STORAGE_KEY,
    DEFAULT_ORDER_SIDEBAR_WIDTH,
    MIN_ORDER_SIDEBAR_WIDTH,
    MAX_ORDER_SIDEBAR_WIDTH,
  );

  return {
    jobSidebarWidth,
    orderSidebarWidth,
    startJobSidebarResize: (event: React.MouseEvent) => startHorizontalPanelResize(
      event,
      jobSidebarWidth,
      setJobSidebarWidth,
      { direction: 'right', min: MIN_JOB_SIDEBAR_WIDTH, max: MAX_JOB_SIDEBAR_WIDTH },
    ),
    startOrderSidebarResize: (event: React.MouseEvent) => startHorizontalPanelResize(
      event,
      orderSidebarWidth,
      setOrderSidebarWidth,
      { direction: 'left', min: MIN_ORDER_SIDEBAR_WIDTH, max: MAX_ORDER_SIDEBAR_WIDTH },
    ),
  };
}
