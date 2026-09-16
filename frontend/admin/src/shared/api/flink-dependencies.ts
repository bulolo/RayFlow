import { apiClient } from './client';

export interface DependencyArtifact {
  id: string;
  name: string;
  groupId: string;
  version: string;
  loadTarget: string;
}
export interface DependencyProfile {
  id: string;
  flinkVersion: string;
  label: string;
  available: boolean;
  reason: string;
  components: DependencyArtifact[];
}
export interface PreparedDependency {
  id: number;
  profileId: string;
  componentId: string;
  version: string;
  storageUri: string;
  checksum: string;
  byteSize: number;
  status: string;
  createdAt: string;
}
export type DependencyAction = 'PREPARE' | 'CHECK' | 'REDOWNLOAD' | 'REGISTER' | 'CLEANUP' | 'PUBLISH_RUNTIME';
export interface DependencyTaskRequest {
  profileId: string;
  action: DependencyAction;
  componentIds?: string[];
  artifactIds?: number[];
}
export interface DependencyTask {
  id: string;
  profileId: string;
  action: DependencyAction;
  status: string;
  items: Array<{ id: string; name: string; status: string; bytes: number; message: string }>;
}
export interface DependencyOverview {
  profiles: DependencyProfile[];
  components: Array<{ component: DependencyArtifact; stored: PreparedDependency | null; registered: boolean; existing?: { id: number; scope: string; storageUri: string; checksum: string; status: string; byteSize: number } | null }>;
  latestTask: DependencyTask | null;
  cleanupCandidates: PreparedDependency[];
  canManage: boolean;
  canPublishRuntime?: boolean;
  runtimeStatus?: string;
}
export function getFlinkDependencies(profileId?: string, signal?: AbortSignal) {
  return apiClient<DependencyOverview>(`/api/flink/dependencies${profileId ? `?profileId=${encodeURIComponent(profileId)}` : ''}`, { signal });
}
export function startFlinkDependencyTask(request: DependencyTaskRequest) {
  return apiClient<DependencyTask>('/api/flink/dependencies/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
}
