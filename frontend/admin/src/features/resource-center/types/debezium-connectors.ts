import type {
  DebeziumCdcJobFormState,
  DebeziumConnectorFormState,
} from '@/features/resource-center/lib/resource-center-forms';

export type PageResponse<T> = {
  list?: T[];
};

export type DebeziumConnector = DebeziumConnectorFormState & {
  id?: number;
  createdAt?: string;
  updatedAt?: string;
};

export type DebeziumCdcJob = DebeziumCdcJobFormState & {
  id?: number;
  deployments?: DebeziumCdcJobDeployment[];
  createdAt?: string;
  updatedAt?: string;
};

export type DebeziumCdcJobDeployment = {
  id?: number;
  jobId?: number;
  connectorId?: number;
  connectorName?: string;
  connectUrl?: string;
  remoteName?: string;
  deploymentStatus?: string;
  remoteState?: string;
  lastError?: string;
  deployedAt?: string;
  updatedAt?: string;
};

export type DebeziumRemoteConnector = {
  name?: string;
  connectorClass?: string;
  type?: string;
  state?: string;
  workerId?: string;
  tasks?: DebeziumRemoteConnectorTask[];
};

export type DebeziumRemoteConnectorTask = {
  id?: number;
  state?: string;
  workerId?: string;
  trace?: string;
};

export type DebeziumRemoteConnectorAction = 'pause' | 'resume' | 'restart' | 'delete';
