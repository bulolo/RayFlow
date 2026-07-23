export interface StarRocksDeploymentRecord {
  id?: number;
  jobId?: number;
  connectionId?: number;
  connectionName?: string;
  feAddress?: string;
  queryPort?: number;
  objectName?: string;
  deploymentStatus?: string;
  lastError?: string;
  deployedAt?: string;
  checkedAt?: string;
  updatedAt?: string;
}

export interface StarRocksDeploymentJob {
  id?: number;
  jobName?: string;
  groupName?: string;
  sortOrder?: number;
  objectType?: string;
  databaseName?: string;
  sqlContent?: string;
  status?: string;
  description?: string;
  deployments?: StarRocksDeploymentRecord[];
  createdAt?: string;
  updatedAt?: string;
}

export interface StarRocksDeploymentJobForm {
  jobName: string;
  groupName: string;
  sortOrder: number;
  objectType: string;
  databaseName: string;
  sqlContent: string;
  status: string;
  description: string;
}
