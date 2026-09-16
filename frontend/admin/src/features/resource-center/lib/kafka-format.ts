export function formatNullable(value?: number) {
  return value === undefined || value === null ? '-' : String(value);
}

export function formatPair(value?: number, total?: number) {
  if (value === undefined || value === null || total === undefined || total === null) return '-';
  return `${value} of ${total}`;
}

export function addNullable(left?: number, right?: number) {
  if (left === undefined || left === null || right === undefined || right === null) return undefined;
  return left + right;
}

export function subtractNullable(left?: number, right?: number) {
  if (left === undefined || left === null || right === undefined || right === null) return undefined;
  return left - right;
}

export function formatSkew(value?: number) {
  if (value === undefined || value === null) return '-';
  const prefix = value > 0 ? '+' : '';
  return `${prefix}${value}%`;
}

export function skewClassName(value?: number) {
  if (value === undefined || value === null || value === 0) return 'text-slate-600';
  if (value >= 20) return 'text-red-600';
  if (value >= 10) return 'text-amber-700';
  return 'text-slate-600';
}

export function formatBytes(value?: number) {
  if (value === undefined || value === null) return '-';
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value / 1024;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex++;
  }
  return `${size.toFixed(size >= 100 ? 0 : 2)} ${units[unitIndex]}`;
}

export function formatNumber(value?: number) {
  if (value === undefined || value === null) return '-';
  return new Intl.NumberFormat('zh-CN').format(value);
}

export function formatSegmentCount(value?: number) {
  if (value === undefined || value === null) return 'N/A';
  return `${value} segment(s)`;
}

export function formatTopicSize(sizeBytes?: number, segmentCount?: number) {
  const size = formatBytes(sizeBytes);
  if (segmentCount === undefined || segmentCount === null) return size;
  return `${size} · ${segmentCount} segments`;
}

export function formatBrokerIds(values?: number[]) {
  return values?.length ? values.join(', ') : '-';
}

export function formatConfigSource(source?: string) {
  if (!source) return '-';
  const labels: Record<string, string> = {
    DEFAULT_CONFIG: 'Default',
    DYNAMIC_BROKER_CONFIG: 'Dynamic broker',
    DYNAMIC_DEFAULT_BROKER_CONFIG: 'Dynamic broker default',
    DYNAMIC_TOPIC_CONFIG: 'Dynamic topic',
    STATIC_BROKER_CONFIG: 'Static broker',
    UNKNOWN: 'Unknown',
  };
  return labels[source] ?? source;
}

export function formatTopicConfigValue(name?: string, value?: string) {
  if (!value) return '-';
  if (name === 'retention.ms') return `${value} (${formatRetention(value)})`;
  if (name === 'retention.bytes' || name === 'segment.bytes' || name === 'max.message.bytes') {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? `${value} (${formatBytes(parsed)})` : value;
  }
  return value;
}

export function formatRetention(value?: string) {
  if (!value) return '-';
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return value;
  const days = parsed / 86400000;
  if (Number.isInteger(days) && days >= 1) return `${days} 天`;
  const hours = parsed / 3600000;
  if (Number.isInteger(hours) && hours >= 1) return `${hours} 小时`;
  return value;
}
