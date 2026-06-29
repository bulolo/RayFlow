import apiClient from './client';
import type { Project } from '../types/api';

export const projectApi = {
  list: () => apiClient.get('/api/projects'),
  create: (data: Partial<Project>) => apiClient.post('/api/projects', data),
  update: (id: number, data: Partial<Project>) => apiClient.put(`/api/projects/${id}`, data),
  delete: (id: number) => apiClient.delete(`/api/projects/${id}`),
};
