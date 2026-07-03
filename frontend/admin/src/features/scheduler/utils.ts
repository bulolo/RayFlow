import type { WorkflowEdge } from '@/features/scheduler/types';

function parseBackendUtcTime(value?: string) {
  if (!value) return null;
  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(normalized);
  const date = new Date(hasZone ? normalized : `${normalized}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatBackendUtcDateTime(value?: string) {
  const date = parseBackendUtcTime(value);
  if (!date) return '-';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatBackendUtcDuration(startedAt?: string, finishedAt?: string) {
  const started = parseBackendUtcTime(startedAt);
  if (!started) return '-';
  const finished = finishedAt ? parseBackendUtcTime(finishedAt) : new Date();
  if (!finished || finished.getTime() < started.getTime()) return '-';
  return `${Math.max(Math.round((finished.getTime() - started.getTime()) / 1000), 1)}s`;
}

export function wouldCauseCycle(fromId: string, toId: string, edges: WorkflowEdge[]): boolean {
  if (fromId === toId) return true;
  const visited = new Set<string>();

  const dfs = (curr: string): boolean => {
    if (curr === fromId) return true;
    visited.add(curr);
    const downstreams = edges.filter((edge) => edge.from === curr).map((edge) => edge.to);
    for (const nextNode of downstreams) {
      if (!visited.has(nextNode) && dfs(nextNode)) {
        return true;
      }
    }
    return false;
  };

  return dfs(toId);
}

export function nextEdgeStrategy(strategy: WorkflowEdge['strategy']): WorkflowEdge['strategy'] {
  const strategyCycle: Array<WorkflowEdge['strategy']> = ['WAIT_SUCCESS', 'WAIT_ENDED', 'WAIT_FAILED'];
  const currentIndex = strategyCycle.indexOf(strategy);
  return strategyCycle[(currentIndex + 1) % strategyCycle.length];
}

export function edgeStrategyLabel(strategy: WorkflowEdge['strategy']) {
  if (strategy === 'WAIT_SUCCESS') return '成功触发';
  if (strategy === 'WAIT_ENDED') return '仅等待结束(忽略失败)';
  return '上游失败时触发';
}
