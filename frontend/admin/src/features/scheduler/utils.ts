import type { Workflow, WorkflowEdge } from '@/features/scheduler/types';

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

export function createWorkflow(workflowsList: Workflow[]): Workflow {
  const nextId = workflowsList.length + 1;
  return {
    id: nextId,
    name: `Workflow_${nextId}`,
    description: '新创建的 Flink 作业编排工作流，包含多任务调度依赖与运行策略。',
    cron: '0 0 12 * * ?',
    period: '每天 12:00',
    status: 'PAUSED',
    nodeCount: 0,
    lastRunTime: '-',
    nextRunTime: '等待配置',
    successRate: '100%',
    executionMode: 'TOPOLOGY',
    failureStrategy: 'BLOCK_ALL',
    concurrentPolicy: 'SERIAL_RUNS',
    variables: [],
  };
}
