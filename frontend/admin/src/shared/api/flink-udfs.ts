import { apiClient } from './client';

export interface FlinkUdfResource {
  id: number;
  udfName: string;
  udfVersion: string;
  className: string;
  functionKind: string;
  sourceCode: string;
  compatibleFlinkVersion: string;
  jarResourceId: number;
  jarChecksum: string;
  systemBuiltIn: boolean;
  jarStorageUri: string;
}

export interface FlinkUdfBuildRequest {
  clusterId: number;
  udfName: string;
  udfVersion: string;
  className: string;
  sourceCode: string;
}

export function listFlinkUdfResources() {
  return apiClient<FlinkUdfResource[]>('/api/flink/udf-resources');
}

export function buildFlinkUdfResource(request: FlinkUdfBuildRequest) {
  return apiClient<FlinkUdfResource>('/api/flink/udf-resources', {
    method: 'POST',
    body: JSON.stringify(request),
  });
}

export function deleteFlinkUdfResource(id: number) {
  return apiClient<void>(`/api/flink/udf-resources/${id}`, { method: 'DELETE' });
}
