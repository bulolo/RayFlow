'use client';

import { useMemo, useState } from 'react';
import { autocompletion, type CompletionContext } from '@codemirror/autocomplete';
import { linter, type Diagnostic } from '@codemirror/lint';
import { EditorView, keymap } from '@codemirror/view';
import { sql } from '@codemirror/lang-sql';
import { oneDark } from '@codemirror/theme-one-dark';
import CodeMirror from '@uiw/react-codemirror';
import { Camera, ChevronDown, Eye, FileCode2, Play, Save, Square, Wand2 } from 'lucide-react';
import type { ColumnInfo, FlinkJob, FlinkJobRequest } from '@/lib/sdk';
import { Badge, Button, Field, SelectField } from '@/components/ui';
import { formatSql, type SqlSchemaMap } from '@/features/development/lib/job-forms';
import { statusTone } from '@/lib/mock';

export type PreviewData = {
  previewType?: string;
  message?: string;
  truncated?: boolean;
  columns: ColumnInfo[];
  data: Array<Record<string, unknown>>;
};

interface SqlEditorProps {
  content: string;
  placeholders?: string[];
  unresolvedPlaceholders?: string[];
  sqlSchema?: SqlSchemaMap;
  onChange: (content: string) => void;
  onFormat: () => void;
  onQuery: () => void;
  onRun: () => void;
  onSave: () => void;
  onCancel: () => void;
  queryDisabled: boolean;
  runDisabled: boolean;
  saveDisabled: boolean;
  cancelDisabled: boolean;
  jobName: string;
  jobDescription?: string;
  status?: string;
}

export function SqlEditor({
  content,
  placeholders = [],
  unresolvedPlaceholders = [],
  sqlSchema = {},
  onChange,
  onFormat,
  onQuery,
  onRun,
  onSave,
  onCancel,
  queryDisabled,
  runDisabled,
  saveDisabled,
  cancelDisabled,
  jobName,
  jobDescription,
  status,
}: SqlEditorProps) {
  const statusMeta = getJobStatusMeta(status);
  const lineCount = useMemo(() => Math.max(content.split('\n').length, 1), [content]);
  const completionOptions = useMemo(() => {
    const keywordOptions = SQL_KEYWORDS.map((keyword) => ({
      label: keyword,
      type: 'keyword' as const,
      apply: keyword,
    }));
    const tableOptions = Object.keys(sqlSchema).map((tableName) => ({
      label: tableName,
      type: 'class' as const,
      detail: 'table',
    }));
    const columnOptions = Array.from(new Set(Object.values(sqlSchema).flat())).map((columnName) => ({
      label: columnName,
      type: 'property' as const,
      detail: 'column',
    }));
    const placeholderOptions = placeholders.map((placeholder) => ({
      label: `\${${placeholder}}`,
      type: 'variable' as const,
      detail: 'variable',
    }));

    return [...keywordOptions, ...tableOptions, ...columnOptions, ...placeholderOptions];
  }, [placeholders, sqlSchema]);

  const editorExtensions = useMemo(
    () => [
      sql({ schema: sqlSchema, upperCaseKeywords: true }),
      oneDark,
      EditorView.lineWrapping,
      linter(() => buildSqlDiagnostics(content, unresolvedPlaceholders)),
      autocompletion({
        override: [
          (context: CompletionContext) => {
            const word = context.matchBefore(/(?:\$\{)?[\w$]*/);
            if (!word || (word.from === word.to && !context.explicit)) return null;
            return {
              from: word.from,
              options: completionOptions,
            };
          },
        ],
      }),
      EditorView.theme({
        '&': {
          height: '100%',
          fontSize: '12px',
          backgroundColor: '#0f172a',
        },
        '.cm-editor': {
          height: '100%',
        },
        '.cm-scroller': {
          height: '100%',
          overflow: 'auto',
          fontFamily: 'var(--font-geist-mono, ui-monospace, SFMono-Regular, Menlo, monospace)',
          lineHeight: '1.6',
        },
        '.cm-content, .cm-gutter': {
          minHeight: '100%',
        },
        '.cm-gutters': {
          backgroundColor: '#f1f5f9',
          color: '#475569',
          borderRight: '1px solid #cbd5e1',
        },
        '.cm-gutter-element': {
          color: '#475569 !important',
        },
        '.cm-activeLine': {
          backgroundColor: 'rgba(59, 130, 246, 0.08)',
        },
        '.cm-activeLineGutter': {
          backgroundColor: 'rgba(59, 130, 246, 0.08)',
        },
        '.cm-selectionBackground, .cm-content ::selection': {
          backgroundColor: 'rgba(59, 130, 246, 0.28) !important',
        },
      }),
      keymap.of([
        {
          key: 'Mod-s',
          run: () => {
            if (!saveDisabled) onSave();
            return true;
          },
        },
        {
          key: 'Mod-Enter',
          run: () => {
            if (!queryDisabled) onQuery();
            return true;
          },
        },
      ]),
    ],
    [completionOptions, content, onQuery, onSave, queryDisabled, saveDisabled, sqlSchema, unresolvedPlaceholders],
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-white font-mono">
      {/* 标题与状态栏 */}
      <div className="flex min-h-[48px] shrink-0 items-center justify-between border-b border-slate-100 bg-zinc-50/50 px-4 py-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-primary/10 bg-primary/5">
            <FileCode2 className="h-3.5 w-3.5 text-primary" />
          </div>
          <span className="shrink-0 rounded-md border border-primary/20 bg-gradient-to-r from-primary/5 to-indigo-50/30 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-primary">
            SQL
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm font-bold leading-5 tracking-tight text-foreground" title={jobName}>
                {jobName}
              </span>
              {statusMeta ? (
                <span className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[9px] font-bold ${statusMeta.badgeClass}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${status === 'RUNNING' ? 'animate-pulse' : ''} ${statusMeta.dotClass}`} />
                  {statusMeta.label}
                </span>
              ) : null}
            </div>
            <div className="mt-0.5 truncate text-xs text-muted-foreground" title={jobDescription || '暂无描述'}>
              {jobDescription || '暂无描述'}
            </div>
          </div>
        </div>
      </div>

      {/* 独立工具操作栏 */}
      <div className="flex min-h-[38px] shrink-0 items-center justify-between gap-3 border-b border-border bg-slate-50/50 px-3 py-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            onClick={onSave}
            disabled={saveDisabled}
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 transition-all"
            title="保存 (Ctrl+S)"
          >
            <Save className="h-4 w-4" />
          </Button>
          <Button
            onClick={onFormat}
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-all"
            title="格式化 SQL"
          >
            <Wand2 className="h-4 w-4 text-primary" />
          </Button>
          <div className="h-3 w-px bg-slate-200 mx-1" />
          <Button
            onClick={onQuery}
            disabled={queryDisabled}
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 flex items-center justify-center text-blue-500 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-30 transition-all"
            title="查询预览 (Ctrl+Enter)"
          >
            <Eye className="h-4 w-4" />
          </Button>
          {status === 'RUNNING' ? (
            <Button
              onClick={onCancel}
              disabled={cancelDisabled}
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 flex items-center justify-center text-rose-500 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 transition-all"
              title="停止运行"
            >
              <Square className="h-4 w-4 fill-current" />
            </Button>
          ) : (
            <Button
              onClick={onRun}
              disabled={runDisabled}
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 flex items-center justify-center text-emerald-500 hover:text-emerald-600 hover:bg-emerald-50 disabled:opacity-30 transition-all"
              title="运行作业"
            >
              <Play className="h-4 w-4 fill-current" />
            </Button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-bold tracking-wider text-muted-foreground bg-slate-100 px-2 py-0.5 rounded">LINES: {lineCount}</span>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden bg-zinc-950">
        <CodeMirror
          className="h-full"
          value={content}
          height="100%"
          basicSetup={{
            autocompletion: true,
            bracketMatching: true,
            closeBrackets: true,
            foldGutter: true,
            highlightActiveLine: true,
            highlightActiveLineGutter: true,
            lineNumbers: true,
          }}
          extensions={editorExtensions}
          placeholder="-- 编写 Flink SQL"
          onChange={(value) => onChange(value)}
        />
      </div>
    </div>
  );
}

const SQL_KEYWORDS = [
  'SELECT',
  'FROM',
  'WHERE',
  'GROUP BY',
  'ORDER BY',
  'HAVING',
  'INSERT INTO',
  'CREATE TABLE',
  'CREATE TEMPORARY TABLE',
  'ALTER TABLE',
  'DROP TABLE',
  'WITH',
  'VALUES',
  'JOIN',
  'LEFT JOIN',
  'RIGHT JOIN',
  'INNER JOIN',
  'FULL JOIN',
  'ON',
  'UNION',
  'UNION ALL',
  'LIMIT',
  'OFFSET',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'AS',
  'AND',
  'OR',
  'NOT',
  'NULL',
  'SET',
];

function buildSqlDiagnostics(content: string, unresolvedPlaceholders: string[]): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  diagnostics.push(...findBracketDiagnostics(content));
  diagnostics.push(...findQuoteDiagnostics(content));
  diagnostics.push(...findUndefinedVariableDiagnostics(content, unresolvedPlaceholders));
  diagnostics.push(...findFormatterDiagnostics(content));
  return diagnostics;
}

function findUndefinedVariableDiagnostics(content: string, unresolvedPlaceholders: string[]): Diagnostic[] {
  if (unresolvedPlaceholders.length === 0) return [];

  const diagnostics: Diagnostic[] = [];
  for (const placeholder of unresolvedPlaceholders) {
    const token = `\${${placeholder}}`;
    const index = content.indexOf(token);
    if (index >= 0) {
      diagnostics.push({
        from: index,
        to: index + token.length,
        severity: 'warning',
        message: `未定义变量 ${token}`,
      });
    }
  }
  return diagnostics;
}

function findBracketDiagnostics(content: string): Diagnostic[] {
  const stack: Array<{ char: string; pos: number }> = [];
  const diagnostics: Diagnostic[] = [];
  const pairs: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  for (let i = 0; i < content.length; i += 1) {
    const char = content[i];
    if (char === '(' || char === '[' || char === '{') {
      stack.push({ char, pos: i });
    } else if (char === ')' || char === ']' || char === '}') {
      const expected = pairs[char];
      const top = stack[stack.length - 1];
      if (!top || top.char !== expected) {
        diagnostics.push({
          from: i,
          to: i + 1,
          severity: 'error',
          message: `未匹配的 ${char}`,
        });
      } else {
        stack.pop();
      }
    }
  }

  for (const item of stack) {
    diagnostics.push({
      from: item.pos,
      to: item.pos + 1,
      severity: 'error',
      message: `未闭合的 ${item.char}`,
    });
  }

  return diagnostics;
}

function findQuoteDiagnostics(content: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  let singleQuotePos = -1;
  let doubleQuotePos = -1;

  for (let i = 0; i < content.length; i += 1) {
    const char = content[i];
    const prev = content[i - 1];
    if (char === '\'' && prev !== '\\' && doubleQuotePos === -1) {
      singleQuotePos = singleQuotePos === -1 ? i : -1;
    }
    if (char === '"' && prev !== '\\' && singleQuotePos === -1) {
      doubleQuotePos = doubleQuotePos === -1 ? i : -1;
    }
  }

  if (singleQuotePos >= 0) {
    diagnostics.push({
      from: singleQuotePos,
      to: singleQuotePos + 1,
      severity: 'error',
      message: '单引号未闭合',
    });
  }
  if (doubleQuotePos >= 0) {
    diagnostics.push({
      from: doubleQuotePos,
      to: doubleQuotePos + 1,
      severity: 'error',
      message: '双引号未闭合',
    });
  }

  return diagnostics;
}

function findFormatterDiagnostics(content: string): Diagnostic[] {
  const normalized = content.trim();
  if (!normalized) return [];

  try {
    formatSql(normalized);
    return [];
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SQL 存在明显语法问题';
    const position = extractErrorOffset(normalized, message);
    return [
      {
        from: position,
        to: Math.min(position + 1, normalized.length),
        severity: 'warning',
        message,
      },
    ];
  }
}

function extractErrorOffset(content: string, message: string): number {
  const lineColumnMatch = message.match(/line\s+(\d+).*column\s+(\d+)/i);
  if (!lineColumnMatch) return 0;

  const line = Number(lineColumnMatch[1]);
  const column = Number(lineColumnMatch[2]);
  if (!Number.isFinite(line) || !Number.isFinite(column) || line < 1 || column < 1) return 0;

  const lines = content.split('\n');
  let offset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    if (i === line - 1) {
      return Math.min(offset + column - 1, content.length);
    }
    offset += lines[i].length + 1;
  }
  return 0;
}

interface JarConfigPanelProps {
  draft: FlinkJobRequest;
  onChange: (value: FlinkJobRequest) => void;
  onSave: () => void;
  onRun: () => void;
  onCancel: () => void;
  saveDisabled: boolean;
  runDisabled: boolean;
  cancelDisabled: boolean;
  clusterName?: string;
  status?: string;
}

export function JarConfigPanel({
  draft,
  onChange,
  onSave,
  onRun,
  onCancel,
  saveDisabled,
  runDisabled,
  cancelDisabled,
  clusterName,
  status,
}: JarConfigPanelProps) {
  const statusMeta = getJobStatusMeta(status);
  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* 标题与状态栏 */}
      <div className="flex min-h-[48px] shrink-0 items-center justify-between border-b border-slate-100 bg-zinc-50/50 px-4 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-primary/10 bg-primary/5">
            <FileCode2 className="h-3.5 w-3.5 text-primary" />
          </div>
          <span className="shrink-0 rounded-md border border-amber-200/50 bg-gradient-to-r from-amber-50 to-orange-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-600">
            JAR
          </span>
          <span className="max-w-[150px] truncate text-sm font-bold tracking-tight text-foreground" title={draft.jobName}>
            {draft.jobName || '未命名作业'}
          </span>
          {clusterName && (
            <span className="hidden shrink-0 rounded border border-border bg-zinc-50 px-2 py-0.5 text-[9px] font-bold text-muted-foreground md:inline-block">
              集群: {clusterName}
            </span>
          )}
          {statusMeta ? (
            <span className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[9px] font-bold ${statusMeta.badgeClass}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${status === 'RUNNING' ? 'animate-pulse' : ''} ${statusMeta.dotClass}`} />
              {statusMeta.label}
            </span>
          ) : null}
        </div>
      </div>

      {/* 独立工具操作栏 */}
      <div className="flex min-h-[38px] shrink-0 items-center justify-between gap-3 border-b border-border bg-slate-50/50 px-3 py-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            onClick={onSave}
            disabled={saveDisabled}
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-30 transition-all"
            title="保存"
          >
            <Save className="h-4 w-4" />
          </Button>
        </div>
        <div className="flex items-center gap-2">
          {status === 'RUNNING' ? (
            <Button
              onClick={onCancel}
              disabled={cancelDisabled}
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 flex items-center justify-center text-rose-500 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 transition-all"
              title="停止运行"
            >
              <Square className="h-4 w-4 fill-current" />
            </Button>
          ) : (
            <Button
              onClick={onRun}
              disabled={runDisabled}
              variant="ghost"
              size="sm"
              className="h-7 w-7 p-0 flex items-center justify-center text-emerald-500 hover:text-emerald-600 hover:bg-emerald-50 disabled:opacity-30 transition-all"
              title="运行作业"
            >
              <Play className="h-4 w-4 fill-current" />
            </Button>
          )}
        </div>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-6">
        <Field
          label="JAR 路径 (后端本地文件)"
          placeholder="e.g. /opt/flink/usrlib/my-job.jar"
          value={draft.content ?? ''}
          onChange={(event) => onChange({ ...draft, content: event.target.value })}
        />
        <Field
          label="入口类 (Main Class，可选)"
          placeholder="e.g. com.example.MyFlinkJob"
          value={draft.mainClass ?? ''}
          onChange={(event) => onChange({ ...draft, mainClass: event.target.value })}
        />
      </div>
    </div>
  );
}

export function PreviewPanel({
  data,
  loading,
  onClear,
  onResizeStart,
  onCollapse,
  onExpand,
  isCollapsed,
}: {
  data: PreviewData | null;
  loading: boolean;
  onClear: () => void;
  onResizeStart: (event: React.MouseEvent) => void;
  onCollapse: () => void;
  onExpand: () => void;
  isCollapsed: boolean;
}) {
  const [activeTab, setActiveTab] = useState<'result' | 'output'>('result');

  const handleTabClick = (tab: 'result' | 'output') => {
    if (activeTab === tab) {
      if (isCollapsed) {
        onExpand();
      } else {
        onCollapse();
      }
    } else {
      setActiveTab(tab);
      if (isCollapsed) {
        onExpand();
      }
    }
  };

  return (
    <div className="min-h-0 border-t border-border bg-white font-mono text-xs text-foreground h-full flex flex-col">
      <div
        role="separator"
        aria-orientation="horizontal"
        title="拖动调整查询结果高度"
        onMouseDown={onResizeStart}
        className="h-1 cursor-row-resize bg-zinc-100 transition hover:bg-primary/20 shrink-0"
      />
      <div className="flex min-h-9 items-center justify-between gap-3 border-b border-border bg-zinc-50 px-3 py-1 shrink-0">
        <div className="flex min-w-0 items-center gap-2">
          {/* Tab 切换栏 */}
          <div className="flex gap-1 border-b border-transparent">
            <button
              type="button"
              onClick={() => handleTabClick('result')}
              className={`px-3 py-1 text-xs font-semibold transition-colors border-b-2 -mb-[5px] ${
                activeTab === 'result'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              查询结果
            </button>
            <button
              type="button"
              onClick={() => handleTabClick('output')}
              className={`px-3 py-1 text-xs font-semibold transition-colors border-b-2 -mb-[5px] ${
                activeTab === 'output'
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              输出
            </button>
          </div>
          <div className="h-4 w-px bg-slate-200 mx-1" />
          {activeTab === 'result' && !isCollapsed && (
            <div className="flex items-center gap-1.5">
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
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          {activeTab === 'result' && !isCollapsed && (
            <button
              type="button"
              onClick={onClear}
              className="shrink-0 rounded border border-border bg-white px-2 py-0.5 text-[10px] text-muted-foreground hover:text-foreground hover:bg-zinc-50"
            >
              清空
            </button>
          )}
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-auto p-2" style={{ display: isCollapsed ? 'none' : 'block' }}>
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-muted-foreground">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-zinc-200 border-t-primary" />
            正在抓取数据...
          </div>
        ) : activeTab === 'result' ? (
          !data ? (
            <div className="flex h-full items-center justify-center text-muted-foreground">暂无预览数据</div>
          ) : data.data.length === 0 ? (
            <div className="flex h-full items-center justify-center text-muted-foreground">查询成功，但结果为空</div>
          ) : (
            <table className="w-full border-collapse text-left text-[11px]">
              <thead>
                <tr className="sticky top-0 border-b border-border bg-zinc-50 text-muted-foreground">
                  {data.columns.map((col, index) => (
                    <th key={col.name ?? `column-${index}`} className="select-none px-3 py-2 font-semibold">
                      {col.name ?? '-'}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.data.map((row, idx) => (
                  <tr key={idx} className="even:bg-zinc-50/20 border-b border-border/70 transition-colors hover:bg-primary/5">
                    {data.columns.map((col, columnIndex) => {
                      const cellKey = col.name ?? `column-${columnIndex}`;
                      const cellValue = col.name ? row[col.name] : undefined;
                      return (
                        <td key={cellKey} className="max-w-xs truncate px-3 py-1.5 transition-colors">
                          {cellValue !== null && cellValue !== undefined ? (
                            cellValue === '' ? (
                              <span className="select-none text-[10px] italic text-zinc-300">empty</span>
                            ) : (
                              String(cellValue)
                            )
                          ) : (
                            <span className="select-none text-[10px] font-normal italic text-zinc-300">null</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : (
          /* 输出 Tab 内容：类似控制台日志样式 */
          <div className="h-full w-full overflow-auto rounded bg-zinc-950 p-3 font-mono text-zinc-300 text-[11px] leading-relaxed selection:bg-primary/30">
            {data?.message ? (
              <pre className="whitespace-pre-wrap break-all">{data.message}</pre>
            ) : (
              <div className="flex h-full items-center justify-center text-zinc-500 italic">暂无输出日志</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function VersionsPanel({ draft, job }: { draft: FlinkJobRequest; job: FlinkJob | null }) {
  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">历史版本</div>
      <div className="mt-3 rounded-lg border border-dashed border-border bg-zinc-50 p-3 text-[11px] font-semibold leading-relaxed text-muted-foreground">
        当前后端还没有独立的版本记录表。这里展示当前草稿快照，后续接入后可展示每次发布版本。
      </div>
      <div className="mt-4 space-y-1 text-xs text-muted-foreground font-medium">
        <InfoRow label="当前作业" value={draft.jobName || job?.jobName || '-'} />
        <InfoRow label="作业类型" value={draft.jobType || job?.jobType || '-'} />
        <InfoRow label="更新时间" value={job?.updatedAt || '-'} />
      </div>
    </div>
  );
}

export function SavepointsPanel({
  isRunning,
  job,
  onTrigger,
  clusterAddress,
}: {
  isRunning: boolean;
  job: FlinkJob | null;
  onTrigger: () => void;
  clusterAddress?: string;
}) {
  const statusMeta = getJobStatusMeta(job?.status);
  const flinkJobIdNode = job?.flinkJobId ? (
    clusterAddress ? (
      <a
        href={getFlinkUiUrl(clusterAddress, job)}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary hover:underline font-semibold"
      >
        {job.flinkJobId}
      </a>
    ) : (
      job.flinkJobId
    )
  ) : (
    '-'
  );

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">保存点 (Savepoints)</div>
      <div className="mt-3 space-y-1 text-xs text-muted-foreground font-medium">
        <InfoRow label="Flink Job ID" value={flinkJobIdNode} />
        <InfoRow label="当前状态" value={statusMeta?.label || '-'} />
        <InfoRow label="恢复路径" value={job?.savepointPath || '-'} />
      </div>
      <Button
        onClick={onTrigger}
        disabled={!job || !isRunning}
        variant="primary"
        className="mt-4 w-full flex items-center justify-center gap-1.5"
      >
        <Camera className="h-3.5 w-3.5" />
        触发 Savepoint
      </Button>
      {!isRunning && <div className="mt-3 text-center text-xs font-medium text-muted-foreground">只有运行中的作业可以触发 Savepoint。</div>}
    </div>
  );
}

export function JobInfoPanel({ job, clusterAddress }: { job: FlinkJob | null; clusterAddress?: string }) {
  const statusMeta = getJobStatusMeta(job?.status);
  const flinkJobIdNode = job?.flinkJobId ? (
    clusterAddress ? (
      <a
        href={getFlinkUiUrl(clusterAddress, job)}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary hover:underline font-semibold"
      >
        {job.flinkJobId}
      </a>
    ) : (
      job.flinkJobId
    )
  ) : (
    '-'
  );

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2">
        <div className="text-xs font-bold text-muted-foreground">信息详情</div>
        <Badge tone={statusTone(job?.status)}>
          {statusMeta?.label || '未知状态'}
        </Badge>
      </div>
      <div className="mt-3 space-y-1 text-xs text-muted-foreground font-medium">
        <InfoRow label="作业 ID" value={job?.id ? String(job.id) : '-'} />
        <InfoRow label="Flink Job ID" value={flinkJobIdNode} />
        <InfoRow label="作业名称" value={job?.jobName || '-'} />
        <InfoRow label="作业类型" value={job?.jobType || '-'} />
        <InfoRow label="提交方式" value={job?.submitType || '-'} />
        <InfoRow label="执行模式" value={job?.executionMode || '-'} />
        <InfoRow label="创建时间" value={job?.createdAt || '-'} />
        <InfoRow label="更新时间" value={job?.updatedAt || '-'} />
      </div>
    </div>
  );
}

function getJobStatusMeta(status?: string) {
  if (!status || status === 'CREATED') return null;

  if (status === 'RUNNING') {
    return {
      label: '运行中',
      dotClass: 'bg-emerald-500',
      badgeClass: 'border-emerald-200/60 bg-emerald-50 text-emerald-700',
    };
  }

  if (status === 'FINISHED') {
    return {
      label: '已完成',
      dotClass: 'bg-sky-500',
      badgeClass: 'border-sky-200/60 bg-sky-50 text-sky-700',
    };
  }

  if (status === 'FAILED' || status === 'ERROR') {
    return {
      label: '失败',
      dotClass: 'bg-rose-500',
      badgeClass: 'border-rose-200/60 bg-rose-50 text-rose-700',
    };
  }

  if (status === 'CANCELED' || status === 'STOPPED') {
    return {
      label: '已停止',
      dotClass: 'bg-zinc-400',
      badgeClass: 'border-zinc-200 bg-zinc-50 text-muted-foreground',
    };
  }

  if (status === 'PENDING') {
    return {
      label: '等待中',
      dotClass: 'bg-amber-500',
      badgeClass: 'border-amber-200/60 bg-amber-50 text-amber-700',
    };
  }

  return {
    label: status,
    dotClass: 'bg-zinc-300',
    badgeClass: 'border-zinc-200 bg-zinc-50 text-muted-foreground',
  };
}

export function SettingsPanel({
  draft,
  clusterList,
  groupOptions,
  onChange,
}: {
  draft: FlinkJobRequest;
  clusterList: Array<{ id?: number; clusterName?: string; clusterScope?: string }>;
  groupOptions: string[];
  onChange: (value: FlinkJobRequest) => void;
}) {
  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="mb-3 border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">作业参数配置</div>
      <div className="space-y-3">
        <Field label="作业名称" value={draft.jobName ?? ''} onChange={(event) => onChange({ ...draft, jobName: event.target.value })} />
        <SelectField
          label="所属目录"
          value={draft.jobGroup ?? ''}
          onValueChange={(value) => onChange({ ...draft, jobGroup: value })}
          options={[
            { label: '未分组', value: '' },
            ...groupOptions.map((group) => ({ label: group, value: group })),
          ]}
        />
        <SelectField
          label="作业类型"
          value={draft.jobType ?? 'SQL'}
          onValueChange={(value) => onChange({ ...draft, jobType: value })}
          options={[
            { label: 'SQL', value: 'SQL' },
            { label: 'JAR', value: 'JAR' },
          ]}
        />
        <SelectField
          label="运行集群"
          value={String(draft.clusterId ?? '')}
          onValueChange={(value) => onChange({ ...draft, clusterId: Number(value) || undefined })}
          options={[
            { label: '选择运行集群', value: '' },
            ...clusterList.map((cluster) => ({ label: cluster.clusterName ?? '-', value: String(cluster.id ?? '') })),
          ]}
        />
        {draft.jobType === 'SQL' && (
          <SelectField
            label="提交方式"
            value={draft.submitType ?? 'REST'}
            onValueChange={(value) => onChange({ ...draft, submitType: value })}
            options={[
              { label: 'REST API (RayFlow SQL Runner)', value: 'REST' },
              { label: 'SQL Gateway', value: 'SQL_GATEWAY' },
            ]}
          />
        )}
        <Field label="并行度" type="number" value={String(draft.parallelism ?? 1)} onChange={(event) => onChange({ ...draft, parallelism: Number(event.target.value) || 1 })} />
        <Field label="启动参数" value={draft.args ?? ''} onChange={(event) => onChange({ ...draft, args: event.target.value })} />
        <Field label="Savepoint 恢复路径" value={draft.savepointPath ?? ''} onChange={(event) => onChange({ ...draft, savepointPath: event.target.value })} />
        <Field label="描述" value={draft.description ?? ''} onChange={(event) => onChange({ ...draft, description: event.target.value })} />
      </div>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="last:border-0 flex items-center justify-between gap-4 border-b border-border/80 py-2">
      <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</span>
      <span className="select-all break-all text-right text-xs font-semibold text-foreground">{value}</span>
    </div>
  );
}

interface FlinkJobLinkInfo {
  flinkJobId?: string;
  status?: string;
  executionMode?: string;
}

export function getFlinkUiUrl(address: string, job: FlinkJobLinkInfo): string {
  const flinkJobId = job.flinkJobId || '';
  const rawAddress = address.replace(/^https?:\/\//, '');
  const [host, portPart] = rawAddress.split(':');
  const port = portPart ? portPart.split('/')[0] : '80';

  const isRunning = job.status === 'RUNNING';
  const subPath = isRunning ? 'running' : 'completed';
  const mode = (job.executionMode || '').toLowerCase();

  // 兼容 Application 或者是 Yarn-Application 模式的 Flink UI 路由
  if (mode.includes('application') || mode.includes('app')) {
    return `/flink-ui/${host}/${port}/#/application/${subPath}/${flinkJobId}/overview`;
  }

  // 兼容 Flink 2.x 的作业详情路由规范
  return `/flink-ui/${host}/${port}/#/job/${subPath}/${flinkJobId}/overview`;
}
