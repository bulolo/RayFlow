import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import customFetch from '@/lib/custom-fetch';

export type NotificationChannelType = 'feishu' | 'webhook' | 'dingtalk' | 'wecom' | 'inapp';

export interface NotificationChannelResp {
  id: number;
  name: string;
  type: NotificationChannelType;
  config?: Record<string, string>;
  enabled?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface NotificationChannelListResp {
  list: NotificationChannelResp[];
  pagination?: {
    is_pager: number;
    page: number;
    size: number;
    total: number;
  };
}

export interface NotificationChannelReq {
  name: string;
  type: NotificationChannelType;
  config?: Record<string, string>;
  enabled?: boolean;
}

const notificationChannelKey = ['notification-channels'];

export function useNotificationChannels(params?: { is_pager?: number; keyword?: string; page?: number; size?: number }) {
  return useQuery({
    queryKey: [...notificationChannelKey, params],
    queryFn: () => {
      const search = new URLSearchParams();
      if (params?.is_pager !== undefined) search.set('is_pager', String(params.is_pager));
      if (params?.keyword) search.set('keyword', params.keyword);
      if (params?.page !== undefined) search.set('page', String(params.page));
      if (params?.size !== undefined) search.set('size', String(params.size));
      const query = search.toString();
      return customFetch<NotificationChannelListResp>(`/api/notification-channels${query ? `?${query}` : ''}`);
    },
  });
}

export function useCreateNotificationChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: NotificationChannelReq) =>
      customFetch<NotificationChannelResp>('/api/notification-channels', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationChannelKey }),
  });
}

export function useUpdateNotificationChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: NotificationChannelReq }) =>
      customFetch<NotificationChannelResp>(`/api/notification-channels/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationChannelKey }),
  });
}

export function useDeleteNotificationChannel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) =>
      customFetch<void>(`/api/notification-channels/${id}`, {
        method: 'DELETE',
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationChannelKey }),
  });
}

export function useTestNotificationChannel() {
  return useMutation({
    mutationFn: (id: number) =>
      customFetch<boolean>(`/api/notification-channels/${id}:test`, {
        method: 'POST',
      }),
  });
}
