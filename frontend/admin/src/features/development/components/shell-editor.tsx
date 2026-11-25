'use client';

import { useMemo } from 'react';
import CodeMirror from '@uiw/react-codemirror';
import { StreamLanguage } from '@codemirror/language';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { BookOpen, BugPlay, FileTerminal, GitBranch, Play, Rocket, Save, Square } from 'lucide-react';
import { Tooltip } from '@/components/ui';
import { EditorMonitoringToolButton, EditorToolButton, getJobStatusMeta } from '@/features/development/components/job-editor-shared';
import { editorShortcutTooltip } from '@/features/development/lib/editor-shortcuts';
import { useDevelopmentEditorShortcuts } from '@/features/development/hooks/use-development-editor-shortcuts';
import { isActiveJobStatus } from '@/shared/domain/job-labels';
import { ACTION_TOOLTIP_CLASS_NAME, type PublishAttentionTone } from '@/features/development/lib/publish-status';
import { CODE_EDITOR_BASIC_SETUP, CODE_EDITOR_VISUAL_EXTENSIONS } from '@/features/development/components/code-editor-config';

export function ShellEditor({ cancelDisabled, content, docUrl, jobDescription, jobName, monitoringDisabled, monitoringTooltip, onOpenMonitoring, onCancel, onChange, onOpenLineage, onPublish, onRun, onRunVersion, onSave, publishDisabled, publishStatusDot, publishTooltip, runDisabled, runTooltip, runVersionDisabled, runVersionTooltip, saveDisabled, status }: {
  cancelDisabled: boolean;
  content: string;
  docUrl?: string;
  jobDescription?: string;
  jobName: string;
  monitoringDisabled: boolean;
  monitoringTooltip: string;
  onOpenMonitoring: () => void;
  onCancel: () => void;
  onChange: (content: string) => void;
  onOpenLineage?: () => void;
  onPublish: () => void;
  onRun: () => void;
  onRunVersion: () => void;
  onSave: () => void;
  publishDisabled: boolean;
  publishStatusDot?: PublishAttentionTone;
  publishTooltip?: string;
  runDisabled: boolean;
  runTooltip?: string;
  runVersionDisabled: boolean;
  runVersionTooltip?: string;
  saveDisabled: boolean;
  status?: string;
}) {
  const statusMeta = getJobStatusMeta(status);
  const lineCount = useMemo(() => Math.max(content.split('\n').length, 1), [content]);
  const active = isActiveJobStatus(status);
  useDevelopmentEditorShortcuts({
    save: { run: onSave, disabled: saveDisabled },
    publish: { run: onPublish, disabled: publishDisabled },
    run: { run: onRun, disabled: runDisabled || active },
    stop: { run: onCancel, disabled: cancelDisabled || !active },
  });

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex min-h-[44px] min-w-0 shrink-0 items-center overflow-hidden border-b border-slate-100 bg-zinc-50/50 px-4 py-1.5 font-sans">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-emerald-200 bg-emerald-50"><FileTerminal className="h-3.5 w-3.5 text-emerald-700" /></div>
          <span className="shrink-0 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-700">Shell</span>
          <Tooltip content={jobName} className="min-w-0 max-w-[40%] shrink"><span className="block min-w-0 truncate text-[13px] font-semibold text-slate-900">{jobName}</span></Tooltip>
          {jobDescription ? <><span className="text-slate-300">/</span><Tooltip content={jobDescription} className="min-w-0 flex-1"><span className="block truncate text-[11px] text-slate-500">{jobDescription}</span></Tooltip></> : <span className="min-w-0 flex-1 truncate text-[11px] text-slate-400">暂无描述</span>}
          {statusMeta ? <span className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[9px] font-bold ${statusMeta.badgeClass}`}><span className={`h-1.5 w-1.5 rounded-full ${active ? 'animate-pulse' : ''} ${statusMeta.dotClass}`} />{statusMeta.label}</span> : null}
        </div>
      </div>
      <div className="flex min-h-[38px] shrink-0 items-center justify-between border-b border-border bg-slate-50/50 px-3 py-1">
        <div className="flex items-center gap-1.5">
          <EditorToolButton onClick={onSave} disabled={saveDisabled} className="flex h-7 w-7 items-center justify-center p-0 text-slate-500 hover:bg-slate-100 hover:text-slate-900" tooltip={editorShortcutTooltip('保存', 'save')}><Save className="h-4 w-4" /></EditorToolButton>
          <div className="mx-1 h-3 w-px bg-slate-200" />
          <EditorToolButton onClick={onPublish} disabled={publishDisabled} className="flex h-7 w-7 items-center justify-center p-0 text-violet-600 hover:bg-violet-50 hover:text-violet-700" statusDot={publishStatusDot} tooltip={publishTooltip ?? '发布最新版本'} tooltipClassName={ACTION_TOOLTIP_CLASS_NAME}><Rocket className="h-4 w-4" /></EditorToolButton>
          <EditorToolButton onClick={onRunVersion} disabled={runVersionDisabled} className="flex h-7 w-7 items-center justify-center p-0 text-green-600 hover:bg-green-50 hover:text-green-700" tooltip={runVersionTooltip ?? '运行正式版本'}><Play className="h-4 w-4" /></EditorToolButton>
          {active ? <EditorToolButton onClick={onCancel} disabled={cancelDisabled} className="flex h-7 w-7 items-center justify-center p-0 text-rose-500 hover:bg-rose-50 hover:text-rose-600" tooltip={editorShortcutTooltip('停止运行', 'stop')}><Square className="h-4 w-4 fill-current" /></EditorToolButton> : <EditorToolButton onClick={onRun} disabled={runDisabled} className="flex h-7 w-7 items-center justify-center p-0 text-emerald-600 hover:bg-emerald-50 hover:text-emerald-700" tooltip={editorShortcutTooltip(runTooltip ?? '调试运行草稿', 'run')}><BugPlay className="h-4 w-4" /></EditorToolButton>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <EditorMonitoringToolButton disabled={monitoringDisabled} onClick={onOpenMonitoring} tooltip={monitoringTooltip} />
          {onOpenLineage ? <EditorToolButton onClick={onOpenLineage} className="flex h-7 w-7 items-center justify-center p-0 text-violet-600 hover:bg-violet-50 hover:text-violet-700" tooltip="打开当前作业的血缘窗口"><GitBranch className="h-4 w-4" /></EditorToolButton> : null}
          {docUrl ? (
            <Tooltip content="查看作业文档">
              <button type="button" onClick={() => window.open(docUrl, '_blank', 'noopener,noreferrer')} aria-label="查看作业文档" className="flex h-7 w-7 items-center justify-center rounded text-primary transition hover:bg-primary/10">
                <BookOpen className="h-4 w-4" />
              </button>
            </Tooltip>
          ) : (
            <Tooltip content="暂无作业文档链接，可在右侧配置关联">
              <span className="flex h-7 w-7 cursor-not-allowed items-center justify-center rounded text-slate-400">
                <BookOpen className="h-4 w-4" />
              </span>
            </Tooltip>
          )}
          <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-bold tracking-wider text-muted-foreground">LINES: {lineCount}</span>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden bg-zinc-950 font-mono">
        <CodeMirror className="h-full" value={content} height="100%" placeholder="#!/usr/bin/env bash" onChange={onChange} basicSetup={CODE_EDITOR_BASIC_SETUP} extensions={[StreamLanguage.define(shell), ...CODE_EDITOR_VISUAL_EXTENSIONS]} />
      </div>
    </div>
  );
}
