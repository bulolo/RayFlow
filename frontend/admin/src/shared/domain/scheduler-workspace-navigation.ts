export type SchedulerWorkspaceMode = 'workflows' | 'designer';

export const SCHEDULER_MODE_PARAM = 'mode';
export const SCHEDULER_WORKFLOW_ID_PARAM = 'workflowId';

export function buildSchedulerWorkspaceUrl(
  pathname: string,
  currentQuery: string,
  mode: SchedulerWorkspaceMode,
  workflowId?: number,
) {
  const params = new URLSearchParams(currentQuery);
  if (mode === 'designer' && workflowId) {
    params.set(SCHEDULER_MODE_PARAM, 'designer');
    params.set(SCHEDULER_WORKFLOW_ID_PARAM, String(workflowId));
  } else {
    params.delete(SCHEDULER_MODE_PARAM);
    params.delete(SCHEDULER_WORKFLOW_ID_PARAM);
  }
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}
