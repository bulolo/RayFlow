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
}

export interface NotificationChannelReq {
  name: string;
  type: NotificationChannelType;
  config?: Record<string, string>;
  enabled?: boolean;
}

const notificationChannelKey = ['notification-channels'];

export function useNotificationChannels() {
  return useQuery({
    queryKey: notificationChannelKey,
    queryFn: () => customFetch<NotificationChannelListResp>('/api/notification-channels'),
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
      customFetch<boolean>(`/api/notification-channels/${id}/test`, {
        method: 'POST',
      }),
  });
}
