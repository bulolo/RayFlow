export interface ApiResult<T> {
  code: number;
  message: string;
  data: T;
}

export interface PageResult<T> {
  records: T[];
  total: number;
  size: number;
  current: number;
  pages: number;
}

export interface Project {
  id: number;
  projectName: string;
  description?: string;
  projectType: 'flink' | 'fluss' | 'paimon';
  createdBy?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface FlinkCluster {
  id: number;
  clusterName: string;
  clusterType: 'standalone' | 'yarn' | 'k8s';
  address: string;
  status: 'RUNNING' | 'STOPPED' | 'UNREACHABLE';
  flinkVersion?: string;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface FlinkJob {
  id: number;
  projectId?: number;
  jobName: string;
  jobType: 'JAR' | 'SQL';
  executionMode: string;
  clusterId?: number;
  flinkJobId?: string;
  status: string;
  content?: string;
  args?: string;
  flinkConfig?: string;
  parallelism?: number;
  savepointPath?: string;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface FlussTopic {
  id: number;
  topicName: string;
  namespaceName: string;
  bucketCount?: number;
  replicationFactor?: number;
  status: string;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PaimonCatalog {
  id: number;
  catalogName: string;
  warehouse: string;
  metastoreType: string;
  options?: string;
  status: string;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
}
