export const dependencyStatusLabels: Readonly<Record<string, string>> = {
  QUEUED: '等待中',
  RUNNING: '处理中',
  SUCCEEDED: '完成',
  FAILED: '失败',
  INTERRUPTED: '任务中断',
  READY: '已就绪',
  CORRUPT: '文件损坏',
  MISSING: '文件缺失',
  PRESENT: '已下载',
  UNAVAILABLE: '存储不可访问',
};

export function isDependencyTaskActive(status?: string) {
  return status === 'QUEUED' || status === 'RUNNING';
}

export function dependencySizeLabel(bytes: number) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
