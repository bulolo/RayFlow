import { formatBackendUtcDateTime } from '@/lib/date';

export function formatBytes(value?: number | null) {
  if (value == null) return '-';
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let index = 0;
  while (size >= 1024 && index < units.length - 1) {
    size /= 1024;
    index++;
  }
  return `${size.toFixed(size >= 10 ? 1 : 2)} ${units[index]}`;
}

export function formatDateTime(value?: string | null) {
  return formatBackendUtcDateTime(value ?? undefined);
}
