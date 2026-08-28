import type { WorkflowEdge } from '@/features/scheduler/types';

export type SchedulerFlinkPublishBadge = {
  label: string;
  statusLabel: string;
  title: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
};

export function flinkJobSchedulePublishBadge(
  publishStatus?: string,
  latestVersion?: string,
  latestVersionImagePublishStatus?: string,
): SchedulerFlinkPublishBadge {
  const version = latestVersion?.trim();
  const imageStatus = latestVersionImagePublishStatus?.trim();
  if (!version) {
    return {
      label: '无运行版本',
      statusLabel: '未发布',
      title: '关联 Flink 作业还没有发布版本，调度运行会被阻断',
      tone: 'neutral',
    };
  }
  if (imageStatus && imageStatus !== 'PUBLISHED') {
    if (imageStatus === 'BUILDING') {
      return {
        label: `运行版本 ${version}`,
        statusLabel: '镜像构建中',
        title: `关联 Flink 作业最新发布版本 ${version} 正在构建镜像，调度运行会被阻断`,
        tone: 'info',
      };
    }
    return {
      label: `运行版本 ${version}`,
      statusLabel: '镜像异常',
      title: `关联 Flink 作业最新发布版本 ${version} 镜像状态为 ${imageStatus}，调度运行会被阻断`,
      tone: 'danger',
    };
  }
  if (publishStatus === 'OUTDATED') {
    return {
      label: `运行版本 ${version}`,
      statusLabel: '草稿待发布',
      title: `调度运行会提交最新发布版本 ${version}；当前作业草稿有未发布改动`,
      tone: 'warning',
    };
  }
  return {
    label: `运行版本 ${version}`,
    statusLabel: '已同步',
    title: `调度运行会提交关联 Flink 作业的最新发布版本 ${version}`,
    tone: 'success',
  };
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
  if (strategy === 'WAIT_SUCCESS') return '成功/跳过触发';
  if (strategy === 'WAIT_ENDED') return '结束触发(含跳过)';
  return '上游失败时触发';
}
