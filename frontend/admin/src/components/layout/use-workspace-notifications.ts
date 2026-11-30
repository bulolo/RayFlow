'use client';

import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getListNotificationRecordsQueryKey,
  markAllNotificationRecordsRead,
  markNotificationRecordRead,
  TENANT_HEADER,
  type NotificationRecordResponse,
  type PageResponseNotificationRecordResponse,
  useListNotificationRecords,
} from '@/shared/api';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? '';
const LIST_SIZE = 20;
const CHANNEL_TYPE = 'inapp';
const LIST_PARAMS = { isPager: 1, page: 1, size: LIST_SIZE, channelType: CHANNEL_TYPE };

function notificationQueryKey(tenantSlug: string | null) {
  return [...getListNotificationRecordsQueryKey(LIST_PARAMS), tenantSlug] as const;
}

function workspaceRequest(tenantSlug: string | null) {
  return { headers: { [TENANT_HEADER]: tenantSlug ?? '' } };
}

export function useWorkspaceNotifications(tenantSlug: string | null, enabled: boolean, polling: boolean) {
  const queryClient = useQueryClient();
  const notifications = useListNotificationRecords(LIST_PARAMS, {
    query: {
      queryKey: notificationQueryKey(tenantSlug),
      enabled: enabled && Boolean(tenantSlug),
      refetchInterval: polling ? 30_000 : false,
      refetchOnWindowFocus: false,
    },
    request: workspaceRequest(tenantSlug),
  });
  const markRead = useMutation({
    mutationFn: ({ id, tenantSlug }: { id: number; tenantSlug: string }) =>
      markNotificationRecordRead(id, workspaceRequest(tenantSlug)),
    onSuccess: (record, { tenantSlug }) => {
      queryClient.setQueryData<PageResponseNotificationRecordResponse>(notificationQueryKey(tenantSlug), (page) =>
        page && {
          ...page,
          list: (page.list ?? []).map((item) => item.id === record.id ? { ...item, ...record } : item),
        },
      );
    },
  });
  const markAllRead = useMutation({
    mutationFn: (tenantSlug: string) =>
      markAllNotificationRecordsRead({ channelType: CHANNEL_TYPE }, workspaceRequest(tenantSlug)),
    onSuccess: (_data, tenantSlug) => {
      const readAt = new Date().toISOString();
      queryClient.setQueryData<PageResponseNotificationRecordResponse>(notificationQueryKey(tenantSlug), (page) =>
        page && {
          ...page,
          list: (page.list ?? []).map((item) => ({ ...item, readAt: item.readAt ?? readAt })),
        },
      );
    },
  });

  useEffect(() => {
    if (!enabled || !tenantSlug) return;
    const queryKey = notificationQueryKey(tenantSlug);
    const params = new URLSearchParams({ channelType: CHANNEL_TYPE, tenantSlug });
    const source = new EventSource(`${API_BASE_URL}/api/notifications/stream?${params}`, { withCredentials: true });
    const refresh = () => void queryClient.invalidateQueries({ queryKey, exact: true });
    let reconnecting = false;

    function handleNotification(event: Event) {
      try {
        const record = JSON.parse((event as MessageEvent<string>).data) as NotificationRecordResponse;
        if (record.channelType !== CHANNEL_TYPE) return;
        queryClient.setQueryData<PageResponseNotificationRecordResponse>(queryKey, (page) => {
          const list = [record, ...(page?.list ?? []).filter((item) => item.id !== record.id)].slice(0, LIST_SIZE);
          return {
            ...page,
            list,
            pagination: page?.pagination ?? { ...LIST_PARAMS, total: list.length, pages: 1 },
          };
        });
      } catch {
        refresh();
      }
    }

    source.addEventListener('notification', handleNotification);
    source.onerror = () => {
      reconnecting = true;
      refresh();
    };
    source.onopen = () => {
      if (reconnecting) {
        reconnecting = false;
        refresh();
      }
    };
    return () => {
      source.removeEventListener('notification', handleNotification);
      source.onerror = null;
      source.onopen = null;
      source.close();
    };
  }, [enabled, queryClient, tenantSlug]);

  return {
    notifications: notifications.data?.list ?? [],
    notificationsLoading: notifications.isLoading,
    refetchNotifications: notifications.refetch,
    markNotificationRead: (id: number) => {
      if (enabled && tenantSlug) markRead.mutate({ id, tenantSlug });
    },
    markAllNotificationsRead: () => {
      if (enabled && tenantSlug) markAllRead.mutate(tenantSlug);
    },
    markAllNotificationsPending: markAllRead.isPending,
  };
}
