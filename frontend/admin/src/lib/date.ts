export function parseBackendUtcTime(value?: string) {
  if (!value) return null;
  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(normalized);
  const date = new Date(hasZone ? normalized : `${normalized}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatBackendUtcDateTime(value?: string) {
  const date = parseBackendUtcTime(value);
  if (!date) return '-';
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

export function formatBackendUtcDuration(startedAt?: string, finishedAt?: string) {
  const started = parseBackendUtcTime(startedAt);
  if (!started) return '-';
  const finished = finishedAt ? parseBackendUtcTime(finishedAt) : new Date();
  if (!finished || finished.getTime() < started.getTime()) return '-';
  const totalSeconds = Math.max(Math.round((finished.getTime() - started.getTime()) / 1000), 1);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const parts: string[] = [];
  if (days) parts.push(`${days}天`);
  if (hours) parts.push(`${hours}时`);
  if (minutes) parts.push(`${minutes}分`);
  if (seconds || !parts.length) parts.push(`${seconds}秒`);
  return parts.join(' ');
}
