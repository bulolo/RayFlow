import type { FlinkJobResponse } from '@/shared/api';
import { isActiveJobStatus } from '@/shared/domain/job-labels';
import { isK8sApplicationJob } from '@/features/development/lib/execution-mode';

export const PUBLISH_TOOLTIP_CLASS_NAME = 'w-max max-w-[min(20rem,calc(100vw-1rem))] whitespace-pre-line break-words text-left leading-5';

export type PublishAttentionTone = 'amber' | 'blue';

export function publishAttentionTone(
  job: FlinkJobResponse | null | undefined,
  hasUnsavedChanges = false,
): PublishAttentionTone | undefined {
  if (!job) return undefined;
  if (hasUnsavedChanges || job.publishStatus !== 'PUBLISHED') return 'amber';
  if (
    isActiveJobStatus(job.status)
    && job.latestVersionName
    && job.currentRunningVersionName !== job.latestVersionName
  ) {
    return 'blue';
  }
  return undefined;
}

export function publishActionTooltip(
  job: FlinkJobResponse,
  enabled: boolean,
  reason: string,
  options: { hasUnsavedChanges?: boolean } = {},
) {
  const action = options.hasUnsavedChanges
    ? isK8sApplicationJob(job) ? '保存当前草稿，发布新版本并构建镜像' : '保存当前草稿并发布新版本'
    : isK8sApplicationJob(job) ? '发布当前保存定义并构建镜像' : '发布当前保存定义';
  if (!enabled) return `发布不可用\n原因：${reason}`;
  const active = isActiveJobStatus(job.status);
  const runningVersion = active ? job.currentRunningVersionName || '草稿' : null;
  const latestVersion = job.latestVersionName;
  const lines = [`操作：${action}`];
  if (runningVersion) {
    lines.push(`当前运行：${runningVersion}`);
  }
  if (latestVersion) {
    const versionNote = runningVersion
      ? runningVersion === latestVersion ? '（与运行版本一致）' : '（重新运行后生效）'
      : '';
    lines.push(`最新发布：${latestVersion}${versionNote}`);
  }
  if (options.hasUnsavedChanges) {
    return [...lines, '草稿状态：有未保存修改（发布时会先保存）'].join('\n');
  }
  if (job.publishStatus === 'OUTDATED') {
    return [...lines, '草稿状态：已修改，尚未发布'].join('\n');
  }
  if (job.publishStatus === 'UNPUBLISHED') {
    return [...lines, '发布状态：尚无发布版本'].join('\n');
  }
  return [...lines, '本次发布：将创建新版本'].join('\n');
}
