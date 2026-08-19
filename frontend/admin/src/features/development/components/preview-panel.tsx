'use client';

import { useEffect, useRef, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { Tooltip } from '@/components/ui';
import type { PreviewData } from '@/features/development/components/job-editor-types';

function formatPreviewCell(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

const DEFAULT_COLUMN_WIDTH = 192;
const MIN_COLUMN_WIDTH = 96;
const MAX_COLUMN_WIDTH = 640;

function previewColumnKey(name: string | undefined, index: number): string {
  return `${name ?? 'column'}-${index}`;
}

export function PreviewPanel({
  data,
  loading,
  running,
  outputLoading,
  outputText,
  activeTab,
  onActiveTabChange,
  showResultTab = true,
  onClear,
  onStop,
  onResizeStart,
  onCollapse,
  onExpand,
  isCollapsed,
}: {
  data: PreviewData | null;
  loading: boolean;
  running: boolean;
  outputLoading: boolean;
  outputText?: string;
  activeTab: 'result' | 'output';
  onActiveTabChange: (tab: 'result' | 'output') => void;
  showResultTab?: boolean;
  onClear: () => void;
  onStop: () => void;
  onResizeStart: (event: React.MouseEvent) => void;
  onCollapse: () => void;
  onExpand: () => void;
  isCollapsed: boolean;
}) {
  const outputRef = useRef<HTMLDivElement | null>(null);
  const columnResizeCleanupRef = useRef<(() => void) | null>(null);
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
  const [resultView, setResultView] = useState<'current' | 'changelog'>('current');
  const changeLog = data?.changeLog ?? [];
  const appendOnly = changeLog.length > 0 && changeLog.every((row) => row.__op === '+I');
  const visibleRows = resultView === 'changelog' ? (data?.changeLog ?? []) : (data?.data ?? []);
  const visibleColumns = resultView === 'changelog'
    ? [
        { name: '__sequence', type: 'BIGINT' },
        { name: '__op', type: 'ROW_KIND' },
        ...(data?.columns ?? []),
      ]
    : (data?.columns ?? []);

  useEffect(() => () => columnResizeCleanupRef.current?.(), []);

  useEffect(() => {
    if (!showResultTab && activeTab === 'result') {
      onActiveTabChange('output');
    }
  }, [activeTab, onActiveTabChange, showResultTab]);

  useEffect(() => {
    if (activeTab !== 'output' || isCollapsed) return;
    const node = outputRef.current;
    if (!node) return;
    const scrollToBottom = () => {
      node.scrollTop = node.scrollHeight;
    };
    scrollToBottom();
    const frame = window.requestAnimationFrame(scrollToBottom);
    const timer = window.setTimeout(scrollToBottom, 80);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [activeTab, isCollapsed, outputLoading, outputText]);

  function handleTabClick(tab: 'result' | 'output') {
    if (activeTab === tab) {
      if (isCollapsed) {
        onExpand();
      } else {
        onCollapse();
      }
    } else {
      onActiveTabChange(tab);
      if (isCollapsed) onExpand();
    }
  }

  function handleColumnResizeStart(event: React.MouseEvent, columnKey: string) {
    event.preventDefault();
    event.stopPropagation();
    columnResizeCleanupRef.current?.();

    const startX = event.clientX;
    const startWidth = columnWidths[columnKey] ?? DEFAULT_COLUMN_WIDTH;
    const handleMouseMove = (moveEvent: MouseEvent) => {
      const nextWidth = Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, startWidth + moveEvent.clientX - startX));
      setColumnWidths((current) => ({ ...current, [columnKey]: nextWidth }));
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', cleanup);
      columnResizeCleanupRef.current = null;
    };
    columnResizeCleanupRef.current = cleanup;
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', cleanup);
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-t border-border bg-white font-mono text-xs text-foreground">
      <Tooltip content="拖动调整调试预览高度">
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="拖动调整调试预览高度"
          onMouseDown={onResizeStart}
          className="h-1 shrink-0 cursor-row-resize bg-zinc-100 transition hover:bg-primary/20"
        />
      </Tooltip>
      <div className="flex min-h-9 shrink-0 items-center justify-between gap-3 border-b border-border bg-zinc-50 px-3 py-1">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex gap-1 border-b border-transparent">
            <button
              type="button"
              onClick={() => handleTabClick('result')}
              disabled={!showResultTab}
              className={`-mb-[5px] border-b-2 px-3 py-1 text-xs font-semibold transition-colors ${
                activeTab === 'result' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground disabled:text-slate-300'
              }`}
            >
              调试预览
            </button>
            <button
              type="button"
              onClick={() => handleTabClick('output')}
              className={`-mb-[5px] border-b-2 px-3 py-1 text-xs font-semibold transition-colors ${
                activeTab === 'output' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              输出
            </button>
          </div>
          <div className="mx-1 h-4 w-px bg-slate-200" />
          {activeTab === 'result' && !isCollapsed ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setResultView('current')}
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${resultView === 'current' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-zinc-100'}`}
              >
                {appendOnly ? '最新 50 条' : '当前结果'}
              </button>
              <Tooltip
                side="bottom"
                tooltipClassName="max-w-sm whitespace-normal text-left leading-5"
                content={(
                  <span>
                    Preview Sink 收到的 Flink RowKind（+I / -U / +U / -D）。仅查询 Paimon <code>$audit_log</code> 时，
                    此处通常为 +I；Paimon 原始操作类型请查看结果自带的 <code>rowkind</code> 列。
                  </span>
                )}
              >
                <button
                  type="button"
                  onClick={() => setResultView('changelog')}
                  aria-label="查看 Changelog；悬停查看含义"
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${resultView === 'changelog' ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-zinc-100'}`}
                >
                  Changelog
                  <CircleHelp className="h-3 w-3" aria-hidden="true" />
                </button>
              </Tooltip>
              {data?.previewType === 'SINK_TABLE' ? (
                <span className="inline-flex items-center rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700">
                  INSERT 预览
                </span>
              ) : null}
              {data?.truncated ? (
                <span className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                  已截断
                </span>
              ) : null}
              {typeof data?.eventCount === 'number' ? (
                <span className="text-[10px] text-muted-foreground">
                  {appendOnly ? `累计接收 ${data.eventCount} 条` : `累计 ${data.eventCount} 个变更`}
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          {running ? (
            <button
              type="button"
              onClick={onStop}
              aria-label="停止调试预览"
              className="shrink-0 rounded border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700 hover:bg-red-100"
            >
              停止预览
            </button>
          ) : null}
          {activeTab === 'result' && !isCollapsed ? (
            <button
              type="button"
              onClick={onClear}
              className="shrink-0 rounded border border-border bg-white px-2 py-0.5 text-[10px] text-muted-foreground hover:bg-zinc-50 hover:text-foreground"
            >
              清空
            </button>
          ) : null}
          {activeTab === 'output' && outputLoading && !isCollapsed ? (
            <span className="inline-flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-zinc-200 border-t-primary" />
              同步中
            </span>
          ) : null}
        </div>
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden p-2" style={{ display: isCollapsed ? 'none' : 'block' }}>
        {activeTab === 'result' && loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-muted-foreground">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-zinc-200 border-t-primary" />
            正在抓取数据...
          </div>
        ) : activeTab === 'result' ? (
          !data ? (
            <div className="flex h-full items-center justify-center text-muted-foreground">暂无预览数据</div>
          ) : visibleRows.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-1 text-muted-foreground">
              <span className={data.status === 'FAILED' ? 'font-semibold text-red-600' : undefined}>
                {data.status === 'FAILED'
                  ? '调试预览运行失败'
                  : running
                    ? '运行中，正在等待首条数据'
                    : data.status === 'FINISHED'
                      ? '查询成功，但结果为空'
                      : `调试作业状态：${data.status ?? '未知'}`}
              </span>
              {data.message ? (
                <span className={`max-w-3xl break-words text-center text-[10px] ${data.status === 'FAILED' ? 'text-red-500' : 'text-zinc-400'}`}>
                  {data.message}
                </span>
              ) : null}
            </div>
          ) : (
            <div className="h-full max-w-full overflow-auto rounded-md border border-border/80 bg-white">
              <table
                className="min-w-full table-fixed border-separate border-spacing-0 text-left text-[11px]"
                style={{ width: visibleColumns.reduce((total, col, index) => total + (columnWidths[previewColumnKey(col.name, index)] ?? DEFAULT_COLUMN_WIDTH), 0) }}
              >
                <colgroup>
                  {visibleColumns.map((col, index) => {
                    const columnKey = previewColumnKey(col.name, index);
                    return <col key={columnKey} style={{ width: columnWidths[columnKey] ?? DEFAULT_COLUMN_WIDTH }} />;
                  })}
                </colgroup>
                <thead>
                  <tr className="text-muted-foreground">
                    {visibleColumns.map((col, index) => (
                      <th
                        key={previewColumnKey(col.name, index)}
                        className="sticky top-0 z-10 whitespace-nowrap border-b border-border bg-zinc-50 px-3 py-2 font-semibold shadow-[inset_0_-1px_0_0_rgba(226,232,240,1)]"
                      >
                        <div className="truncate pr-1">{col.name ?? '-'}</div>
                        <button
                          type="button"
                          aria-label={`调整 ${col.name ?? `第 ${index + 1} 列`} 列宽`}
                          onMouseDown={(event) => handleColumnResizeStart(event, previewColumnKey(col.name, index))}
                          className="absolute right-0 top-0 h-full w-2 cursor-col-resize touch-none select-none border-r border-transparent hover:border-primary/50 hover:bg-primary/10"
                        />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((row, idx) => (
                    <tr key={idx} className="even:bg-zinc-50/20 transition-colors hover:bg-primary/5">
                      {visibleColumns.map((col, columnIndex) => {
                        const cellKey = previewColumnKey(col.name, columnIndex);
                        const cellValue = col.name ? row[col.name] : undefined;
                        const formattedCellValue = cellValue !== null && cellValue !== undefined && cellValue !== ''
                          ? formatPreviewCell(cellValue)
                          : null;
                        return (
                          <td key={cellKey} className="border-b border-border/70 px-3 py-1.5 transition-colors">
                            {cellValue !== null && cellValue !== undefined ? (
                              cellValue === '' ? (
                                <span className="select-none text-[10px] italic text-zinc-300">empty</span>
                              ) : (
                                <Tooltip content={formattedCellValue} side="top">
                                  <div className="w-full truncate">{formattedCellValue}</div>
                                </Tooltip>
                              )
                            ) : (
                              <span className="select-none text-[10px] italic text-zinc-300">null</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div ref={outputRef} className="h-full w-full overflow-auto rounded bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-300 selection:bg-primary/30">
            {outputLoading && !outputText ? (
              <div className="flex h-full items-center justify-center gap-2 text-zinc-500">
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-zinc-700 border-t-primary" />
                正在等待返回输出...
              </div>
            ) : outputText ? (
              <pre className="whitespace-pre-wrap break-all">{outputText}</pre>
            ) : (
              <div className="flex h-full items-center justify-center italic text-zinc-500">暂无输出日志</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
