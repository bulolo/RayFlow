export interface FlinkJobLinkInfo {
  id?: number;
  executionMode?: string;
  flinkJobId?: string;
  k8sDeploymentName?: string;
  status?: string;
}

export function getFlinkUiUrl(address: string, job: FlinkJobLinkInfo): string {
  const flinkJobId = job.flinkJobId || '';
  const isRunning = job.status === 'RUNNING';
  const subPath = isRunning ? 'running' : 'completed';

  const baseUrl = job.id ? `/api/flink/jobs/${job.id}/ui` : address.replace(/\/+$/, '');

  if (!flinkJobId) {
    return baseUrl + '/';
  }

  return `${baseUrl}/#/job/${subPath}/${flinkJobId}/overview`;
}
