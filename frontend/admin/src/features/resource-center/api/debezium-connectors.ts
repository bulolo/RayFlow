import {
  checkAllDebeziumCdcJobSourceTableCdc,
  checkDebeziumConnector as checkDebeziumConnectorSdk,
  checkDebeziumCdcJobSourceTableCdc,
  createDebeziumCdcJob,
  createDebeziumConnector as createDebeziumConnectorSdk,
  deleteDebeziumCdcJob,
  deleteDebeziumConnector as deleteDebeziumConnectorSdk,
  deleteDebeziumRemoteConnector,
  deployDebeziumCdcJob,
  getListDebeziumCdcJobsQueryKey,
  getListDebeziumConnectorsQueryKey,
  listDebeziumCdcJobs,
  type ListDebeziumCdcJobsParams,
  LARGE_PAGE_PARAMS,
  type Pagination,
  listDebeziumConnectors as listDebeziumConnectorsSdk,
  listDebeziumRemoteConnectors as listDebeziumRemoteConnectorsSdk,
  pauseDebeziumRemoteConnector,
  restartDebeziumRemoteConnector,
  restartDebeziumRemoteConnectorTask as restartDebeziumRemoteConnectorTaskSdk,
  resetDebeziumCdcJobDeployment,
  resumeDebeziumRemoteConnector,
  syncAllDebeziumCdcJobDeploymentStatus,
  syncDebeziumCdcJobDeploymentStatus,
  uninstallDebeziumCdcJob,
  updateDebeziumCdcJob,
  updateDebeziumConnector as updateDebeziumConnectorSdk,
} from '@/shared/api';
import type {
  DebeziumCdcCheckResult,
  DebeziumCdcJob,
  DebeziumConnector,
  DebeziumRemoteConnector,
  DebeziumRemoteConnectorAction,
} from '@/features/resource-center/types/debezium-connectors';
import type {
  DebeziumCdcJobFormState,
  DebeziumConnectorFormState,
} from '@/features/resource-center/lib/resource-center-forms';

const debeziumListParams = LARGE_PAGE_PARAMS;
type DebeziumListResponse<T> = { list?: T[]; pagination?: Pagination };
export type DebeziumJobListParams = Omit<ListDebeziumCdcJobsParams, 'sort' | 'order'> & {
  status?: 'ACTIVE' | 'INACTIVE';
  connectorId?: number;
  deploymentStatus?: 'DEPLOYED' | 'FAILED' | 'UNINSTALLED' | 'NONE';
  sort?: 'jobName' | 'updatedAt';
  order?: 'asc' | 'desc';
};

export const debeziumConnectorQueryKey = getListDebeziumConnectorsQueryKey(debeziumListParams);
export const debeziumJobQueryKey = (params: DebeziumJobListParams) => getListDebeziumCdcJobsQueryKey(params);

export async function listDebeziumConnectors(): Promise<DebeziumListResponse<DebeziumConnector>> {
  const response = await listDebeziumConnectorsSdk(debeziumListParams);
  return { ...response, list: response.list as DebeziumConnector[] | undefined };
}

export function createDebeziumConnector(data: DebeziumConnectorFormState) {
  return createDebeziumConnectorSdk(data);
}

export function updateDebeziumConnector({ id, data }: { id: number; data: DebeziumConnectorFormState }) {
  return updateDebeziumConnectorSdk(id, data);
}

export function deleteDebeziumConnector(id: number) {
  return deleteDebeziumConnectorSdk(id);
}

export function checkDebeziumConnector(id: number) {
  return checkDebeziumConnectorSdk(id);
}

export async function listDebeziumJobs(params: DebeziumJobListParams): Promise<DebeziumListResponse<DebeziumCdcJob>> {
  const response = await listDebeziumCdcJobs(params);
  return { ...response, list: response.list as DebeziumCdcJob[] | undefined };
}

export function createDebeziumJob(data: DebeziumCdcJobFormState) {
  return createDebeziumCdcJob(data);
}

export function updateDebeziumJob({ id, data }: { id: number; data: DebeziumCdcJobFormState }) {
  return updateDebeziumCdcJob(id, data);
}

export function deleteDebeziumJob(id: number) {
  return deleteDebeziumCdcJob(id);
}

export function deployDebeziumJob({ jobId, connectorId, snapshotMode }: { jobId: number; connectorId: number; snapshotMode?: string }) {
  return deployDebeziumCdcJob(jobId, { connectorId, snapshotMode });
}

export function resetDebeziumJobDeployment({ jobId, connectorId, offsetStorageTopic }: { jobId: number; connectorId: number; offsetStorageTopic?: string }) {
  return resetDebeziumCdcJobDeployment(jobId, { connectorId, offsetStorageTopic });
}

export async function syncDebeziumJobDeploymentStatus(jobId: number): Promise<DebeziumCdcJob> {
  return syncDebeziumCdcJobDeploymentStatus(jobId) as Promise<DebeziumCdcJob>;
}

export async function syncAllDebeziumJobDeploymentStatus(): Promise<DebeziumListResponse<DebeziumCdcJob>> {
  const response = await syncAllDebeziumCdcJobDeploymentStatus();
  return { ...response, list: response.list as DebeziumCdcJob[] | undefined };
}

export function checkDebeziumJobSourceTableCdc(jobId: number): Promise<DebeziumCdcCheckResult> {
  return checkDebeziumCdcJobSourceTableCdc(jobId) as Promise<DebeziumCdcCheckResult>;
}

export async function checkAllDebeziumJobSourceTableCdc(): Promise<DebeziumListResponse<DebeziumCdcCheckResult>> {
  const response = await checkAllDebeziumCdcJobSourceTableCdc();
  return { ...response, list: (response.list ?? []) as DebeziumCdcCheckResult[] };
}

export function uninstallDebeziumJobDeployment({ jobId, connectorId }: { jobId: number; connectorId: number }) {
  return uninstallDebeziumCdcJob(jobId, { connectorId });
}

export async function listDebeziumRemoteConnectors(connectorId: number): Promise<DebeziumRemoteConnector[]> {
  return listDebeziumRemoteConnectorsSdk(connectorId);
}

export function operateDebeziumRemoteConnector({
  action,
  connectorId,
  name,
}: {
  action: DebeziumRemoteConnectorAction;
  connectorId: number;
  name: string;
}) {
  if (action === 'delete') {
    return deleteDebeziumRemoteConnector(connectorId, name);
  }
  if (action === 'pause') {
    return pauseDebeziumRemoteConnector(connectorId, name);
  }
  if (action === 'resume') {
    return resumeDebeziumRemoteConnector(connectorId, name);
  }
  return restartDebeziumRemoteConnector(connectorId, name);
}

export function restartDebeziumRemoteConnectorTask({
  connectorId,
  name,
  taskId,
}: {
  connectorId: number;
  name: string;
  taskId: number;
}) {
  return restartDebeziumRemoteConnectorTaskSdk(connectorId, name, taskId);
}
