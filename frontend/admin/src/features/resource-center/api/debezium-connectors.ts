import { customFetch } from '@/shared/api';
import type {
  DebeziumCdcJob,
  DebeziumConnector,
  DebeziumRemoteConnector,
  DebeziumRemoteConnectorAction,
  PageResponse,
} from '@/features/resource-center/types/debezium-connectors';
import type {
  DebeziumCdcJobFormState,
  DebeziumConnectorFormState,
} from '@/features/resource-center/lib/resource-center-forms';

export const debeziumConnectorQueryKey = ['debezium-connectors'];
export const debeziumJobQueryKey = ['debezium-cdc-jobs'];

export function listDebeziumConnectors() {
  return customFetch<PageResponse<DebeziumConnector>>('/api/debezium/connectors?isPager=0&page=1&size=500');
}

export function createDebeziumConnector(data: DebeziumConnectorFormState) {
  return customFetch('/api/debezium/connectors', { method: 'POST', body: JSON.stringify(data) });
}

export function updateDebeziumConnector({ id, data }: { id: number; data: DebeziumConnectorFormState }) {
  return customFetch(`/api/debezium/connectors/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export function deleteDebeziumConnector(id: number) {
  return customFetch(`/api/debezium/connectors/${id}`, { method: 'DELETE' });
}

export function checkDebeziumConnector(id: number) {
  return customFetch<boolean>(`/api/debezium/connectors/${id}:check`, { method: 'POST' });
}

export function listDebeziumJobs() {
  return customFetch<PageResponse<DebeziumCdcJob>>('/api/debezium/jobs?isPager=0&page=1&size=500');
}

export function createDebeziumJob(data: DebeziumCdcJobFormState) {
  return customFetch('/api/debezium/jobs', { method: 'POST', body: JSON.stringify(data) });
}

export function updateDebeziumJob({ id, data }: { id: number; data: DebeziumCdcJobFormState }) {
  return customFetch(`/api/debezium/jobs/${id}`, { method: 'PUT', body: JSON.stringify(data) });
}

export function deleteDebeziumJob(id: number) {
  return customFetch(`/api/debezium/jobs/${id}`, { method: 'DELETE' });
}

export function deployDebeziumJob({ jobId, connectorId }: { jobId: number; connectorId: number }) {
  return customFetch<boolean>(`/api/debezium/jobs/${jobId}:deploy?connectorId=${connectorId}`, { method: 'POST' });
}

export function syncDebeziumJobDeploymentStatus(jobId: number) {
  return customFetch<DebeziumCdcJob>(`/api/debezium/jobs/${jobId}:sync-deployment-status`, { method: 'POST' });
}

export function syncAllDebeziumJobDeploymentStatus() {
  return customFetch<PageResponse<DebeziumCdcJob>>('/api/debezium/jobs/sync-deployment-status', { method: 'POST' });
}

export function uninstallDebeziumJobDeployment({ jobId, connectorId }: { jobId: number; connectorId: number }) {
  return customFetch<boolean>(`/api/debezium/jobs/${jobId}:uninstall?connectorId=${connectorId}`, { method: 'POST' });
}

export function listDebeziumRemoteConnectors(connectorId: number) {
  return customFetch<DebeziumRemoteConnector[]>(`/api/debezium/connectors/${connectorId}/remote-connectors`);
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
  const encodedName = encodeURIComponent(name);
  if (action === 'delete') {
    return customFetch<boolean>(`/api/debezium/connectors/${connectorId}/remote-connectors/${encodedName}`, { method: 'DELETE' });
  }
  return customFetch<boolean>(`/api/debezium/connectors/${connectorId}/remote-connectors/${encodedName}:${action}`, { method: 'POST' });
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
  return customFetch<boolean>(`/api/debezium/connectors/${connectorId}/remote-connectors/${encodeURIComponent(name)}/tasks/${taskId}:restart`, { method: 'POST' });
}
