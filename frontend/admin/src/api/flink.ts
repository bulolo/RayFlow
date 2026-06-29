import apiClient from './client';
import type { FlinkCluster, FlinkJob } from '../types/api';

export const flinkApi = {
  listJobs: (params?: { current?: number; size?: number }) =>
    apiClient.get('/api/flink/jobs', { params }),

  getJob: (id: number) =>
    apiClient.get(`/api/flink/jobs/${id}`),

  submitJob: (data: Partial<FlinkJob>) =>
    apiClient.post('/api/flink/jobs', data),

  updateJob: (id: number, data: Partial<FlinkJob>) =>
    apiClient.put(`/api/flink/jobs/${id}`, data),

  cancelJob: (id: number) =>
    apiClient.post(`/api/flink/jobs/${id}/cancel`),

  deleteJob: (id: number) =>
    apiClient.delete(`/api/flink/jobs/${id}`),

  triggerSavepoint: (id: number, data: { targetDirectory: string; cancelJob?: boolean }) =>
    apiClient.post(`/api/flink/jobs/${id}/savepoints`, data),

  listClusters: () =>
    apiClient.get('/api/flink/clusters'),

  getCluster: (id: number) =>
    apiClient.get(`/api/flink/clusters/${id}`),

  createCluster: (data: Partial<FlinkCluster>) =>
    apiClient.post('/api/flink/clusters', data),

  updateCluster: (id: number, data: Partial<FlinkCluster>) =>
    apiClient.put(`/api/flink/clusters/${id}`, data),

  checkCluster: (id: number) =>
    apiClient.post(`/api/flink/clusters/${id}/check`),

  deleteCluster: (id: number) =>
    apiClient.delete(`/api/flink/clusters/${id}`),
};
