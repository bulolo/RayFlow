export function schedulerStatusLabel(status?: string) {
  const labels: Record<string, string> = {
    FAILED: '失败',
    FINISHED: '已完成',
    IDLE: '空闲',
    PENDING: '等待中',
    RUNNING: '运行中',
    SKIPPED: '已跳过',
    SUCCESS: '成功',
    CANCELED: '已取消',
  };
  return status ? labels[status] ?? status : '-';
}

export function executionStatusTone(status?: string): 'success' | 'warning' | 'danger' | 'neutral' | 'info' {
  if (status === 'SUCCESS') return 'success';
  if (status === 'RUNNING' || status === 'RETRYING' || status === 'PENDING') return 'warning';
  if (status === 'FAILED') return 'danger';
  if (status === 'CANCELED') return 'neutral';
  return 'neutral';
}

export function isTerminalExecutionStatus(status?: string) {
  return status === 'SUCCESS' || status === 'FAILED' || status === 'CANCELED';
}

export function schedulerExecutionRunner(triggerType?: string, creatorName?: string) {
  if (triggerType === 'SCHEDULE') return '系统调度';
  if (triggerType === 'OPEN_API') return '开放 API';
  return creatorName || '-';
}
