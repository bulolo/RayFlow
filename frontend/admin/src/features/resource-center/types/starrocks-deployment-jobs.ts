import type {
  StarRocksDeployment,
  StarRocksDeploymentJobRequest,
  StarRocksDeploymentJobResponse,
} from '@/shared/api';

export type StarRocksDeploymentRecord = StarRocksDeployment;
export type StarRocksDeploymentJob = StarRocksDeploymentJobResponse;

export interface StarRocksDeploymentJobForm extends StarRocksDeploymentJobRequest {
  jobName: string;
  groupName: string;
  sortOrder: number;
  objectType: string;
  databaseName: string;
  sqlContent: string;
  status: string;
  description: string;
}
