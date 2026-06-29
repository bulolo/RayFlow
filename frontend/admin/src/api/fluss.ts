import apiClient from './client';
import type { FlussTopic } from '../types/api';

export const flussApi = {
  listTopics: () => apiClient.get('/api/fluss/topics'),
  getTopic: (id: number) => apiClient.get(`/api/fluss/topics/${id}`),
  createTopic: (data: Partial<FlussTopic>) => apiClient.post('/api/fluss/topics', data),
  updateTopic: (id: number, data: Partial<FlussTopic>) =>
    apiClient.put(`/api/fluss/topics/${id}`, data),
  deleteTopic: (id: number) => apiClient.delete(`/api/fluss/topics/${id}`),
};
