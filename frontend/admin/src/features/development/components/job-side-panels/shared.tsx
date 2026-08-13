'use client';

import { HelpCircle } from 'lucide-react';
import { Tooltip } from '@/components/ui';
import { formatBackendUtcDateTime } from '@/lib/date';

export function imagePublishStatusMeta(status?: string) {
  if (status === 'BUILDING') {
    return {
      label: '镜像构建中',
      description: 'Worker 正在构建镜像并推送到镜像仓库，完成后会自动回写镜像地址和构建日志。',
      tone: 'warning' as const,
      boxClassName: 'border-amber-200 bg-amber-50/70 text-amber-800',
      textClassName: 'text-amber-700',
    };
  }
  if (status === 'FAILED') {
    return {
      label: '镜像构建失败',
      description: '镜像构建或推送失败，请查看构建日志定位原因。',
      tone: 'danger' as const,
      boxClassName: 'border-rose-200 bg-rose-50/70 text-rose-800',
      textClassName: 'text-rose-700',
    };
  }
  if (status === 'PUBLISHED') {
    return {
      label: '镜像已发布',
      description: '镜像已构建并推送到镜像仓库。',
      tone: 'success' as const,
      boxClassName: 'border-emerald-100 bg-emerald-50/60 text-emerald-800',
      textClassName: 'text-emerald-800',
    };
  }
  return null;
}

export function FieldLabelWithHelp({ content, label }: { content: string; label: string }) {
  return (
    <div className="mb-1.5 flex items-center gap-1.5">
      <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
      <Tooltip
        content={content}
        side="right"
        tooltipClassName="w-72 whitespace-normal text-left leading-5"
      >
        <HelpCircle className="h-3.5 w-3.5 cursor-help text-slate-400" />
      </Tooltip>
    </div>
  );
}

export function standaloneDependencyModeMeta(jarBaseline?: string) {
  if (jarBaseline === 'RUNTIME_MANAGED') {
    return {
      label: '运行时级：Standalone 自行处理作业依赖',
      shortLabel: '运行时级',
      description: '当前运行时已自行安装 Paimon、Paimon Action、CDC、Kafka、数据库驱动、UDF、文件系统 Plugin 等作业依赖；RayFlow 不会随作业提交附加 JAR。',
      toneClassName: 'border-emerald-200 bg-emerald-50/70 text-emerald-900',
    };
  }
  return {
    label: '作业级：依赖随作业提交',
    shortLabel: '作业级',
    description: 'Standalone 未声明全局依赖处理方式；连接器、驱动、Catalog 和 UDF 等附加 JAR 需要在当前作业中选择并随作业提交。',
    toneClassName: 'border-amber-200 bg-amber-50/70 text-amber-900',
  };
}

export function formatDateTime(value?: string) {
  return formatBackendUtcDateTime(value);
}

export function formatActorName(name?: string, id?: number) {
  if (name) return name;
  return id ? `用户 #${id}` : '-';
}

export function formatEpochMillis(value: unknown) {
  if (value === undefined || value === null || value === '') return '-';
  const date = new Date(Number(value));
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString();
}

export function readText(source: Record<string, unknown> | undefined, key: string) {
  const value = source?.[key];
  return value === undefined || value === null || value === '' ? '-' : String(value);
}

export function readNumber(source: Record<string, unknown> | undefined, key: string) {
  const value = source?.[key];
  return typeof value === 'number' ? value : Number(value ?? 0) || 0;
}

export function formatMillis(value: unknown) {
  const millis = Number(value);
  if (!Number.isFinite(millis) || millis <= 0) return '-';
  if (millis < 1000) return `${millis}ms`;
  if (millis < 60_000) return `${(millis / 1000).toFixed(1)}s`;
  return `${Math.floor(millis / 60_000)}m ${Math.round((millis % 60_000) / 1000)}s`;
}

export function formatBytes(value: unknown) {
  if (value === undefined || value === null || value === '') return '-';
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return '-';
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size >= 10 || unitIndex === 0 ? size.toFixed(0) : size.toFixed(1)} ${units[unitIndex]}`;
}

export function checkpointStatusTone(status: unknown): 'success' | 'warning' | 'danger' | 'neutral' {
  const normalized = String(status ?? '').toUpperCase();
  if (normalized === 'COMPLETED') return 'success';
  if (normalized === 'FAILED') return 'danger';
  if (normalized === 'IN_PROGRESS') return 'warning';
  return 'neutral';
}
