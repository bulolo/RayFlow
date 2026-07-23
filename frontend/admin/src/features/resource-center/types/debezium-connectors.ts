import type {
  DebeziumCdcJobResponse,
  DebeziumConnectorResponse,
  DebeziumRemoteConnectorResponse,
} from '@/shared/api';

export type DebeziumConnector = DebeziumConnectorResponse;

export type DebeziumCdcJob = Omit<DebeziumCdcJobResponse, 'deployments'> & {
  deployments?: DebeziumCdcJobDeployment[];
};

export type DebeziumCdcJobDeployment = NonNullable<DebeziumCdcJobResponse['deployments']>[number] & {
  connectorId?: number;
  connectorName?: string;
  remoteName?: string;
  remoteState?: string;
  connectUrl?: string;
};

export type DebeziumRemoteConnector = DebeziumRemoteConnectorResponse;
export type DebeziumRemoteConnectorTask = NonNullable<DebeziumRemoteConnectorResponse['tasks']>[number];

export type DebeziumRemoteConnectorAction = 'pause' | 'resume' | 'restart' | 'delete';
