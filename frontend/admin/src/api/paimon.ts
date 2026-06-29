import apiClient from './client';
import type { PaimonCatalog } from '../types/api';

export const paimonApi = {
  listCatalogs: () => apiClient.get('/api/paimon/catalogs'),
  getCatalog: (id: number) => apiClient.get(`/api/paimon/catalogs/${id}`),
  createCatalog: (data: Partial<PaimonCatalog>) => apiClient.post('/api/paimon/catalogs', data),
  updateCatalog: (id: number, data: Partial<PaimonCatalog>) =>
    apiClient.put(`/api/paimon/catalogs/${id}`, data),
  deleteCatalog: (id: number) => apiClient.delete(`/api/paimon/catalogs/${id}`),
};
