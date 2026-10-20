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
  createdAt?: string;
}

export interface FlinkUdfBuildRequest {
  clusterId: number;
  udfName: string;
  udfVersion: string;
  className: string;
  sourceCode: string;
}

export interface FlinkUdfDraft {
  id: number;
  udfName: string;
  className: string;
  sourceCode: string;
  updatedAt?: string;
}

export interface FlinkUdfDraftRequest {
  id?: number;
  udfName: string;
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

export function listFlinkUdfDrafts() {
  return apiClient<FlinkUdfDraft[]>('/api/flink/udf-resources/drafts');
}

export function saveFlinkUdfDraft(request: FlinkUdfDraftRequest) {
  return apiClient<FlinkUdfDraft>('/api/flink/udf-resources/drafts', {
    method: 'PUT',
    body: JSON.stringify(request),
  });
}

export function deleteFlinkUdfDraft(id: number) {
  return apiClient<void>(`/api/flink/udf-resources/drafts/${id}`, { method: 'DELETE' });
}

export function deleteFlinkUdfResource(id: number) {
  return apiClient<void>(`/api/flink/udf-resources/${id}`, { method: 'DELETE' });
}
