export interface FlinkJobLinkInfo {
  executionMode?: string;
  flinkJobId?: string;
  status?: string;
}

export function getFlinkUiUrl(address: string, job: FlinkJobLinkInfo): string {
  const flinkJobId = job.flinkJobId || '';
  const rawAddress = address.replace(/^https?:\/\//, '');
  const [host, portPart] = rawAddress.split(':');
  const port = portPart ? portPart.split('/')[0] : '80';

  const isRunning = job.status === 'RUNNING';
  const subPath = isRunning ? 'running' : 'completed';
  const mode = (job.executionMode || '').toLowerCase();

  if (mode.includes('application') || mode.includes('app')) {
    return `/flink-ui/${host}/${port}/#/application/${subPath}/${flinkJobId}/overview`;
  }

  return `/flink-ui/${host}/${port}/#/job/${subPath}/${flinkJobId}/overview`;
}
