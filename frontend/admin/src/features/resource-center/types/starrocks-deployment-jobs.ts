import type {
  Deployment,
  StarRocksDeploymentJobRequest,
  StarRocksDeploymentJobResponse,
} from '@/shared/api';

export type StarRocksDeploymentRecord = Deployment;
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
