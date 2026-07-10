export interface FlinkJobLinkInfo {
  id?: number;
  executionMode?: string;
  flinkJobId?: string;
  status?: string;
}

export function getFlinkUiUrl(address: string, job: FlinkJobLinkInfo): string {
  const flinkJobId = job.flinkJobId || '';
  const isRunning = job.status === 'RUNNING';
  const subPath = isRunning ? 'running' : 'completed';
  const mode = (job.executionMode || '').toLowerCase();

  const baseUrl = job.id ? `/api/flink/jobs/${job.id}/ui` : address.replace(/\/+$/, '');

  if (!flinkJobId) {
    return baseUrl + '/';
  }

  if (mode.includes('application') || mode.includes('app')) {
    return `${baseUrl}/#/application/${subPath}/${flinkJobId}/overview`;
  }

  return `${baseUrl}/#/job/${subPath}/${flinkJobId}/overview`;
}
