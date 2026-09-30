import { apiClient } from './client';

export interface DependencyArtifact {
  id: string;
  name: string;
  groupId: string;
  version: string;
  loadTarget: string;
  purpose?: string;
}
export interface DependencyProfile {
  id: string;
  flinkVersion: string;
  minimumFlinkVersion: string;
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
export type DependencyAction = 'PUBLISH' | 'PREPARE' | 'CHECK' | 'REDOWNLOAD' | 'CLEANUP' | 'PUBLISH_RUNTIME' | 'RESTART_RUNTIME';
export interface DependencyTaskRequest {
  profileId: string;
  action: DependencyAction;
  componentIds?: string[];
  artifactIds?: number[];
  componentVersions?: Record<string, string>;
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
  components: Array<{ component: DependencyArtifact; resourceId?: number | null; resourceUri?: string | null; published?: boolean; publishedVersion?: string | null; publishedUri?: string | null; stored: PreparedDependency | null; existing?: { id: number; scope: string; storageUri: string; checksum: string; status: string; byteSize: number } | null }>;
  latestTask: DependencyTask | null;
  cleanupCandidates: PreparedDependency[];
  canManage: boolean;
  canPublishRuntime?: boolean;
  runtimeStatus?: string;
}
export function getFlinkDependencies(profileId?: string, signal?: AbortSignal) {
  return apiClient<DependencyOverview>(`/api/platform/flink/dependencies${profileId ? `?profileId=${encodeURIComponent(profileId)}` : ''}`, { signal });
}
export function startFlinkDependencyTask(request: DependencyTaskRequest) {
  return apiClient<DependencyTask>('/api/platform/flink/dependencies/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) });
}

export function saveFlinkDependencyProfile(profile: DependencyProfile, create: boolean) {
  return apiClient<DependencyProfile>(`/api/platform/flink/dependencies/profiles${create ? '' : `/${encodeURIComponent(profile.id)}`}`, { method: create ? 'POST' : 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile) });
}

export function deleteFlinkDependencyProfile(profileId: string) {
  return apiClient<void>(`/api/platform/flink/dependencies/profiles/${encodeURIComponent(profileId)}`, { method: 'DELETE' });
}
