export interface RuntimeClusterLike {
  clusterType?: string;
  deploymentMode?: string;
}

export interface RuntimeJobLike {
  executionMode?: string;
  submitType?: string;
}

export type JobType = 'SQL' | 'JAR' | string;
export type SubmitType = 'REST' | 'SQL_GATEWAY' | 'K8S_APPLICATION';

export function allowedSubmitTypes(jobType: JobType, executionMode: string): SubmitType[] {
  if (executionMode === 'k8s-application') return ['K8S_APPLICATION'];
  return jobType === 'SQL' ? ['REST', 'SQL_GATEWAY'] : ['REST'];
}

export function buildSubmitTypeOptions(jobType: JobType, executionMode: string) {
  return allowedSubmitTypes(jobType, executionMode).map((value) => ({
    label: value === 'REST' ? 'REST API' : value === 'SQL_GATEWAY' ? 'SQL Gateway（推荐）' : 'K8s Operator',
    value,
  }));
}

export function defaultSubmitType(jobType: JobType, executionMode: string): SubmitType {
  if (executionMode === 'k8s-application') return 'K8S_APPLICATION';
  if (executionMode === 'k8s-session') return 'REST';
  return jobType === 'SQL' ? 'SQL_GATEWAY' : 'REST';
}

export function normalizeSubmitType(
  jobType: JobType,
  executionMode: string,
  submitType?: string,
): SubmitType {
  const allowed = allowedSubmitTypes(jobType, executionMode);
  return allowed.includes(submitType as SubmitType) ? submitType as SubmitType : defaultSubmitType(jobType, executionMode);
}

export function isRuntimeAvailableForExecutionMode(
  cluster: RuntimeClusterLike,
  executionMode: string,
) {
  const isK8sApplication = cluster.clusterType === 'kubernetes' && cluster.deploymentMode === 'application';
  const isK8sSession = cluster.clusterType === 'kubernetes' && cluster.deploymentMode === 'session';
  if (executionMode === 'k8s-application') return isK8sApplication;
  if (executionMode === 'k8s-session') return isK8sSession;
  return !isK8sApplication && !isK8sSession;
}

export function isK8sApplicationJob(job: RuntimeJobLike | null | undefined) {
  return job?.submitType === 'K8S_APPLICATION' || job?.executionMode === 'k8s-application';
}

export function isK8sSessionJob(job: RuntimeJobLike | null | undefined) {
  return job?.executionMode === 'k8s-session';
}
