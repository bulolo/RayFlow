import type {
  DebeziumCdcJobResponse,
  DebeziumConnectorResponse,
  DebeziumDeployment,
  DebeziumRemoteConnectorResponse,
} from '@/shared/api';

export type DebeziumConnector = DebeziumConnectorResponse;
export type DebeziumCdcJob = DebeziumCdcJobResponse;
export type DebeziumCdcJobDeployment = DebeziumDeployment;
export type DebeziumCdcDetailRow = { schema?: string; table?: string; cdc?: boolean; error?: string };
export type DebeziumCdcCheckResult = {
  jobId?: number;
  jobName?: string;
  cdcStatus?: string;
  detail?: DebeziumCdcDetailRow[];
  checkedAt?: string;
};

export type DebeziumRemoteConnector = DebeziumRemoteConnectorResponse;
export type DebeziumRemoteConnectorTask = NonNullable<DebeziumRemoteConnectorResponse['tasks']>[number];

export type DebeziumRemoteConnectorAction = 'pause' | 'resume' | 'restart' | 'delete';
