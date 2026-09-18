export function jobNameError(jobName?: string | null) {
  const value = jobName?.trim() ?? '';
  if (!value) return '请输入作业名称';
  if (value.includes('_')) return '作业名称不能包含下划线 _';
  return undefined;
}
