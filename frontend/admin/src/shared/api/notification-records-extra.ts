import { customFetch } from '@/shared/api/client';

export function markAllInAppNotificationRecordsRead() {
  return customFetch<void>('/api/notifications:read-all?channelType=inapp', {
    method: 'POST',
  });
}
