'use client';

import { BookOpen, Bug, FileCode2, Rocket, Save, Square } from 'lucide-react';
import type { FlinkJobRequest } from '@/shared/api/generated';
import { Tooltip } from '@/components/ui';
import { EditorToolButton, getJobStatusMeta } from '@/features/development/components/job-editor-shared';

interface JarConfigPanelProps {
  cancelDisabled: boolean;
  clusterName?: string;
  draft: FlinkJobRequest;
  docUrl?: string;
  onCancel: () => void;
  onChange: (value: FlinkJobRequest) => void;
  onPublish: () => void;
  onRun: () => void;
  onSave: () => void;
  publishDisabled: boolean;
  runDisabled: boolean;
  runTooltip?: string;
  saveDisabled: boolean;
  status?: string;
}

export function JarConfigPanel({
  cancelDisabled,
  clusterName,
  draft,
  docUrl,
  onCancel,
  onChange,
  onPublish,
  onRun,
  onSave,
  publishDisabled,
  runDisabled,
  runTooltip = '运行调试',
  saveDisabled,
  status,
}: JarConfigPanelProps) {
  const statusMeta = getJobStatusMeta(status);
  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex min-h-[48px] shrink-0 items-center justify-between border-b border-slate-100 bg-zinc-50/50 px-4 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-primary/10 bg-primary/5">
            <FileCode2 className="h-3.5 w-3.5 text-primary" />
          </div>
          <span className="shrink-0 rounded-md border border-amber-200/50 bg-gradient-to-r from-amber-50 to-orange-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-600">
            JAR
          </span>
          <Tooltip content={draft.jobName || '未命名作业'}>
            <span className="max-w-[150px] truncate text-sm font-bold tracking-tight text-foreground">{draft.jobName || '未命名作业'}</span>
          </Tooltip>
          {clusterName ? (
            <span className="hidden shrink-0 rounded border border-border bg-zinc-50 px-2 py-0.5 text-[9px] font-bold text-muted-foreground md:inline-block">
              Flink 运行时: {clusterName}
            </span>
          ) : null}
          {statusMeta ? (
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[9px] font-bold ${statusMeta.badgeClass}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${status === 'RUNNING' ? 'animate-pulse' : ''} ${statusMeta.dotClass}`} />
              {statusMeta.label}
            </span>
          ) : null}
          {docUrl ? (
            <Tooltip content="查看作业文档">
              <button
                type="button"
                onClick={() => window.open(docUrl, '_blank')}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-primary/20 bg-primary/5 text-primary transition hover:bg-primary/10"
              >
                <BookOpen className="h-3 w-3" />
              </button>
            </Tooltip>
          ) : (
            <Tooltip content="暂无作业文档链接，可在右侧配置关联">
              <span className="flex h-5 w-5 shrink-0 cursor-not-allowed items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-400">
                <BookOpen className="h-3 w-3" />
              </span>
            </Tooltip>
          )}
        </div>
      </div>

      <div className="flex min-h-[38px] shrink-0 items-center justify-between gap-3 border-b border-border bg-slate-50/50 px-3 py-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <EditorToolButton
            onClick={onSave}
            disabled={saveDisabled}
            className="flex h-7 w-7 items-center justify-center p-0 text-slate-500 transition-all hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30"
            tooltip="保存"
          >
            <Save className="h-4 w-4" />
          </EditorToolButton>
        </div>
        <div className="flex items-center gap-2">
          <EditorToolButton
            onClick={onPublish}
            disabled={publishDisabled}
            className="flex h-7 w-7 items-center justify-center p-0 text-violet-600 transition-all hover:bg-violet-50 hover:text-violet-700 disabled:opacity-30"
            tooltip="发布最新版本"
          >
            <Rocket className="h-4 w-4" />
          </EditorToolButton>
          {status === 'RUNNING' ? (
            <EditorToolButton
              onClick={onCancel}
              disabled={cancelDisabled}
              className="flex h-7 w-7 items-center justify-center p-0 text-rose-500 transition-all hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
              tooltip="停止运行"
            >
              <Square className="h-4 w-4 fill-current" />
            </EditorToolButton>
          ) : (
            <EditorToolButton
              onClick={onRun}
              disabled={runDisabled}
              className="flex h-7 w-7 items-center justify-center p-0 text-emerald-500 transition-all hover:bg-emerald-50 hover:text-emerald-600 disabled:opacity-30"
              tooltip={runTooltip}
            >
              <Bug className="h-4 w-4" />
            </EditorToolButton>
          )}
        </div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-6">
        <label className="block">
          <span className="mb-1.5 block text-xs font-bold text-muted-foreground">入口类 (Main Class，可选)</span>
          <input
            value={draft.mainClass ?? ''}
            onChange={(event) => onChange({ ...draft, mainClass: event.target.value })}
            placeholder="e.g. com.example.MyFlinkJob"
            className="h-9 w-full rounded-lg border border-border bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:opacity-50"
          />
        </label>
      </div>
    </div>
  );
}
