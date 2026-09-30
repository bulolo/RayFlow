import type { JobExecutionResponse } from '@/shared/api';
import { formatBackendUtcDateTime } from '@/lib/date';
import type { JobResponse } from '@/shared/api';

export type ExecutionRuntimeSummary = {
  applicationImage?: string;
  clusterName?: string;
  executionMode?: string;
  jobManagerCpu?: number | string;
  jobManagerMemory?: string;
  parallelism?: number | string;
  serverConnectionId?: number | string;
  starrocksConnectionId?: number | string;
  submitter?: string;
  taskManagerCpu?: number | string;
  taskManagerMemory?: string;
  taskSlots?: number | string;
  versionName?: string;
};

type SqlPreviewOutput = {
  changeLog?: Array<Record<string, unknown>>;
  data?: Array<Record<string, unknown>>;
  eventCount?: number;
  jobId?: string;
  message?: string;
  previewType?: string;
  status?: string;
  truncated?: boolean;
};

export function isActiveExecutionStatus(status?: string | null) {
  return ['CREATED', 'SUBMITTING', 'RUNNING', 'RESTARTING'].includes(status ?? '');
}

export function formatExecutionTime(value?: string) {
  return formatBackendUtcDateTime(value);
}

export function formatExecutionDuration(value?: number) {
  if (value === undefined || value === null) return '-';
  if (value < 1000) return `${value} ms`;
  const seconds = Math.floor(value / 1000);
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  if (minutes === 0) return `${remainingSeconds} 秒`;
  return `${minutes} 分 ${remainingSeconds} 秒`;
}

export function executionStageLabel(row?: JobExecutionResponse | null) {
  if (!row) return '-';
  if (row.status === 'FAILED' && !row.flinkJobId) return '提交阶段失败';
  if (row.status === 'FAILED' && row.flinkJobId) return 'Flink 运行失败';
  if (row.status === 'FINISHED') return '执行完成';
  if (row.status === 'RESTARTING') return 'Flink 自动重启中';
  if (isActiveExecutionStatus(row.status)) return '执行中';
  if (row.status === 'CANCELED') return '已取消';
  return row.status || '-';
}

export function executionErrorLabel(row?: JobExecutionResponse | null) {
  return row?.flinkJobId ? 'Flink 错误' : 'RayFlow 提交错误';
}

export function executionLogLabel(row?: JobExecutionResponse | null) {
  return ['FAILED', 'ERROR'].includes(row?.status ?? '') ? executionErrorLabel(row) : '运行日志';
}

export function buildSqlPreviewOutputText(preview?: SqlPreviewOutput | null, loading = false, running = false) {
  const status = preview?.status || (loading ? 'SUBMITTING' : running ? 'RUNNING' : 'UNKNOWN');
  const lines = [
    '==== RayFlow 调试预览输出 ====',
    '[Preview] sink=Preview Sink',
    `[Preview] status=${status}`,
    `[Preview] flinkJobId=${preview?.jobId || '-'}`,
    `[Preview] previewType=${preview?.previewType || '-'}`,
    `[Preview] eventCount=${preview?.eventCount ?? 0}`,
    `[Preview] snapshotRows=${preview?.data?.length ?? 0}`,
    `[Preview] changelogRows=${preview?.changeLog?.length ?? 0}`,
    `[Preview] truncated=${preview?.truncated ? 'true' : 'false'}`,
    `[Preview] message=${preview?.message || (loading ? '正在提交调试预览' : running ? '调试预览运行中' : '-')}`,
  ];
  if (status === 'FAILED') {
    lines.push('', '==== 调试预览错误 ====', preview?.message || '调试预览运行失败');
  }
  return lines.join('\n');
}

function normalizeText(value?: string | null) {
  return value?.trim() || '-';
}

export function parseExecutionRuntimeSummary(row?: JobExecutionResponse | null): ExecutionRuntimeSummary {
  if (!row?.submitPayload?.trim()) {
    return {
      parallelism: undefined,
      versionName: row?.versionName ?? undefined,
    };
  }
  try {
    const payload = JSON.parse(row.submitPayload) as Record<string, unknown>;
    return {
      applicationImage: typeof payload.applicationImage === 'string' ? payload.applicationImage : undefined,
      clusterName: typeof payload.clusterName === 'string' ? payload.clusterName : undefined,
      executionMode: typeof payload.executionMode === 'string' ? payload.executionMode : undefined,
      jobManagerCpu: typeof payload.jobManagerCpu === 'number' || typeof payload.jobManagerCpu === 'string' ? payload.jobManagerCpu : undefined,
      jobManagerMemory: typeof payload.jobManagerMemory === 'string' ? payload.jobManagerMemory : undefined,
      parallelism: typeof payload.parallelism === 'number' || typeof payload.parallelism === 'string' ? payload.parallelism : undefined,
      serverConnectionId: typeof payload.serverConnectionId === 'number' || typeof payload.serverConnectionId === 'string' ? payload.serverConnectionId : undefined,
      starrocksConnectionId: typeof payload.starrocksConnectionId === 'number' || typeof payload.starrocksConnectionId === 'string' ? payload.starrocksConnectionId : undefined,
      submitter: typeof payload.submitter === 'string' ? payload.submitter : undefined,
      taskManagerCpu: typeof payload.taskManagerCpu === 'number' || typeof payload.taskManagerCpu === 'string' ? payload.taskManagerCpu : undefined,
      taskManagerMemory: typeof payload.taskManagerMemory === 'string' ? payload.taskManagerMemory : undefined,
      taskSlots: typeof payload.taskSlots === 'number' || typeof payload.taskSlots === 'string' ? payload.taskSlots : undefined,
      versionName: typeof payload.versionName === 'string' ? payload.versionName : row.versionName ?? undefined,
    };
  } catch {
    return {
      versionName: row.versionName ?? undefined,
    };
  }
}

function buildFlinkSubmitParameters(job?: JobResponse | null) {
  if (!job) return ['[Flink] jobContext=-'];
  return [
    `[Flink] submitType=${normalizeText(job.submitType)}`,
    `[Flink] executionMode=${normalizeText(job.executionMode)}`,
    `[Flink] runtimeMode=${normalizeText(job.runtimeMode)}`,
    `[Flink] clusterId=${job.clusterId ?? '-'}`,
    `[Flink] parallelism=${job.parallelism ?? '-'}`,
    `[Flink] savepointPath=${normalizeText(job.savepointPath)}`,
    `[Flink] args=${normalizeText(job.args)}`,
    `[Flink] flinkConfig=${normalizeText(job.flinkConfig)}`,
    `[Flink] jarUri=${normalizeText(job.jarUri)}`,
    `[Flink] mainClass=${normalizeText(job.mainClass)}`,
    `[Flink] dependencyRefs=${normalizeText(job.dependencyRefs)}`,
    `[Flink] applicationImage=${normalizeText(job.applicationImage)}`,
  ];
}

function buildStarRocksExecutionParameters(job?: JobResponse | null) {
  if (!job) return ['[StarRocks SQL] jobContext=-'];
  return [
    `[StarRocks SQL] executor=JDBC`,
    `[StarRocks SQL] connectionId=${job.starrocksConnectionId ?? '-'}`,
    `[StarRocks SQL] executionMode=${normalizeText(job.starrocksExecutionMode)}`,
  ];
}

export function buildRayFlowExecutionInfo(row?: JobExecutionResponse | null, job?: JobResponse | null) {
  if (!row) return '';
  const lines = [
    `[RayFlow] execution=${row.id ?? '-'}`,
    `[RayFlow] jobId=${row.jobId ?? job?.id ?? '-'}`,
    `[RayFlow] jobName=${job?.jobName || '-'}`,
    `[RayFlow] jobType=${job?.jobType || '-'}`,
    `[RayFlow] publishStatus=${job?.publishStatus || '-'}`,
    `[RayFlow] stage=${executionStageLabel(row)}`,
    `[RayFlow] status=${row.status ?? '-'}`,
    `[RayFlow] version=${row.versionName ?? '草稿'}`,
    `[RayFlow] versionId=${row.versionId ?? '-'}`,
    ...(job?.jobType === 'STARROCKS_SQL' ? [] : [`[RayFlow] flinkJobId=${row.flinkJobId || '-'}`]),
    `[RayFlow] k8sDeploymentName=${row.k8sDeploymentName || '-'}`,
    `[RayFlow] startTime=${formatExecutionTime(row.startTime)}`,
    `[RayFlow] endTime=${formatExecutionTime(row.endTime)}`,
    `[RayFlow] duration=${formatExecutionDuration(row.duration)}`,
    `[RayFlow] createdAt=${formatExecutionTime(row.createdAt)}`,
    `[RayFlow] updatedAt=${formatExecutionTime(row.updatedAt)}`,
    '',
    job?.jobType === 'SHELL' ? '==== Shell 执行参数 ====' : job?.jobType === 'STARROCKS_SQL' ? '==== StarRocks SQL 执行参数 ====' : '==== Flink 提交参数 ====',
  ];
  if (row.submitPayload?.trim()) {
    lines.push(row.submitPayload.trim());
  } else if (job?.jobType === 'STARROCKS_SQL') {
    lines.push(...buildStarRocksExecutionParameters(job));
  } else {
    lines.push(...buildFlinkSubmitParameters(job));
  }
  return lines.join('\n');
}

export function buildExecutionOutputText(row?: JobExecutionResponse | null, job?: JobResponse | null) {
  if (!row) return '';
  return [
    '==== RayFlow 信息 ====',
    buildRayFlowExecutionInfo(row, job),
    '',
    `==== ${job?.jobType === 'SHELL' ? 'Shell 终端输出' : job?.jobType === 'STARROCKS_SQL' ? 'StarRocks SQL 输出' : executionLogLabel(row)} ====`,
    row.errorLog?.trim() || (row.status === 'RUNNING'
      ? job?.jobType === 'SHELL' ? 'Shell 作业正在远程服务器运行，等待命令结束。' : job?.jobType === 'STARROCKS_SQL' ? 'StarRocks SQL 正在执行，等待数据库返回结果。' : '作业正在运行，等待 Flink 返回运行日志。'
      : '本次执行暂无日志。'),
  ].join('\n');
}

export function buildFallbackExecutionOutputText(errorMessage: string, job?: JobResponse | null) {
  const lines = [
    '==== RayFlow 信息 ====',
    '[RayFlow] execution=-',
    `[RayFlow] jobId=${job?.id ?? '-'}`,
    `[RayFlow] jobName=${job?.jobName || '-'}`,
    `[RayFlow] jobType=${job?.jobType || '-'}`,
    ...(job?.jobType === 'STARROCKS_SQL' ? buildStarRocksExecutionParameters(job) : [
      `[RayFlow] runtimeMode=${job?.runtimeMode || '-'}`,
      `[RayFlow] submitType=${job?.submitType || '-'}`,
      `[RayFlow] executionMode=${job?.executionMode || '-'}`,
      `[RayFlow] clusterId=${job?.clusterId ?? '-'}`,
      `[RayFlow] parallelism=${job?.parallelism ?? '-'}`,
    ]),
    `[RayFlow] publishStatus=${job?.publishStatus || '-'}`,
    '[RayFlow] stage=提交阶段失败',
    '[RayFlow] status=FAILED',
    '[RayFlow] version=草稿',
    '[RayFlow] versionId=-',
    '[RayFlow] flinkJobId=-',
    `[RayFlow] startTime=${formatExecutionTime(new Date().toISOString())}`,
    '[RayFlow] endTime=-',
    '[RayFlow] duration=-',
    '',
    '==== Flink 提交参数 ====',
    ...buildFlinkSubmitParameters(job),
    '',
    '==== RayFlow 提交错误 ====',
    errorMessage,
  ];
  return lines.join('\n');
}
