export type DevelopmentLeftPanelTab = 'jobs' | 'variables';

export const DEVELOPMENT_VIEW_MODE_KEY = 'rayflow_development_view_mode';

export type DevelopmentViewMode = 'develop' | 'ops';

export function normalizeViewMode(value: string | string[] | null | undefined): DevelopmentViewMode | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === 'develop' || raw === 'ops' ? raw : null;
}
