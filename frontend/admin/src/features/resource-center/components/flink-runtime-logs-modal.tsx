'use client';

import { Button, Modal, Tooltip } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import {
  useGetFlinkRuntimeLogContent,
  useListFlinkRuntimeLogs,
  type FlinkRuntimeLogProcessResponse,
  type FlinkRuntimeResponse,
} from '@/shared/api';
import { RefreshCw, Search } from 'lucide-react';
import { useMemo, useState } from 'react';

function formatLogSize(size?: number) {
  if (size === undefined || size === null) return '';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function compactLogFileName(name?: string) {
  if (!name) return '-';
  if (name.length <= 64) return name;
  return `${name.slice(0, 34)}…${name.slice(-25)}`;
}

function preferredLogFile(process: FlinkRuntimeLogProcessResponse) {
  const processHint = process.processType === 'JOB_MANAGER' ? 'standalonesession' : 'taskexecutor';
  const files = process.files ?? [];
  return (
    files.find((file) => file.name?.includes(processHint) && file.name.endsWith('.log')) ??
    files.find((file) => file.name?.endsWith('.log')) ??
    files[0]
  );
}

export function FlinkRuntimeLogsModal({
  runtime,
  onOpenChange,
}: {
  runtime: FlinkRuntimeResponse;
  onOpenChange: (open: boolean) => void;
}) {
  const [selectedProcessKey, setProcessKey] = useState('');
  const [selectedFileName, setFileName] = useState('');
  const [query, setQuery] = useState('');
  const list = useListFlinkRuntimeLogs(runtime.id!, {
    query: { gcTime: 0, refetchOnWindowFocus: false },
  });
  const processes = list.data?.processes ?? [];
  const selectedProcess =
    processes.find((process) => `${process.processType}:${process.processId}` === selectedProcessKey) ??
    processes[0];
  const processKey = selectedProcess ? `${selectedProcess.processType}:${selectedProcess.processId}` : '';
  const fileName =
    selectedProcess?.files?.find((file) => file.name === selectedFileName)?.name ??
    (selectedProcess ? preferredLogFile(selectedProcess)?.name : '') ??
    '';
  const log = useGetFlinkRuntimeLogContent(
    runtime.id!,
    {
      processType: selectedProcess?.processType ?? '',
      processId: selectedProcess?.processId,
      fileName,
    },
    { query: { enabled: Boolean(selectedProcess && fileName), gcTime: 0, refetchOnWindowFocus: false } },
  );
  const content = fileName && !log.isError ? (log.data?.content ?? '') : '';
  const truncated = Boolean(fileName && !log.isError && log.data?.truncated);
  const loadingList = list.isFetching;
  const loadingContent = Boolean(fileName && log.isFetching);
  const error = list.error ?? (fileName ? log.error : null);
  const matchCount = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return 0;
    return content.toLowerCase().split(needle).length - 1;
  }, [content, query]);
  const visibleContent = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return content;
    return content
      .split('\n')
      .map((line, index) => ({ line, lineNumber: index + 1 }))
      .filter(({ line }) => line.toLowerCase().includes(needle))
      .map(({ line, lineNumber }) => `${lineNumber}: ${line}`)
      .join('\n');
  }, [content, query]);

  async function refreshLogs() {
    await Promise.all([list.refetch(), ...(fileName ? [log.refetch()] : [])]);
  }

  function selectProcess(value: string) {
    setProcessKey(value);
    const process = processes.find((item) => `${item.processType}:${item.processId}` === value);
    const nextFile = process ? preferredLogFile(process) : undefined;
    setFileName(nextFile?.name ?? '');
  }

  return (
    <Modal
      open={Boolean(runtime)}
      onOpenChange={onOpenChange}
      size="fullscreen"
      showSubmit={false}
      cancelLabel="关闭"
      title={`运行日志 · ${runtime?.clusterName ?? ''}`}
      description="直接读取 Session 集群 Flink REST 提供的 JobManager / TaskManager 日志文件。"
    >
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {getErrorMessage(error, '读取 Flink 运行日志失败')}
        </p>
      ) : null}
      <div className="flex h-full min-h-[65vh] flex-col gap-3">
        <div className="grid gap-3">
          <div className="grid gap-3 md:grid-cols-[minmax(16rem,0.8fr)_minmax(20rem,1.2fr)]">
            <label className="grid min-w-0 gap-1 text-xs font-bold text-slate-600">
              进程
              <select
                className="h-9 min-w-0 rounded-lg border border-border bg-white px-3 text-sm font-medium"
                value={processKey}
                onChange={(event) => selectProcess(event.target.value)}
              >
                {processes.map((process) => (
                  <option
                    key={`${process.processType}:${process.processId}`}
                    value={`${process.processType}:${process.processId}`}
                  >
                    {process.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid min-w-0 gap-1 text-xs font-bold text-slate-600">
              日志文件
              <Tooltip asChild content={fileName}>
                <select
                  className="h-9 w-full min-w-0 max-w-full truncate rounded-lg border border-border bg-white px-3 text-sm font-medium"
                  value={fileName}
                  onChange={(event) => setFileName(event.target.value)}
                >
                  {(selectedProcess?.files ?? []).map((file) => (
                    <option key={file.name} value={file.name}>
                      {compactLogFileName(file.name)}
                      {file.size !== undefined ? ` · ${formatLogSize(file.size)}` : ''}
                    </option>
                  ))}
                </select>
              </Tooltip>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-64 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索日志内容"
              />
            </div>
            {['Classpath:', 'ERROR', 'Exception'].map((keyword) => (
              <Button key={keyword} size="sm" className="h-9" onClick={() => setQuery(keyword)}>
                {keyword}
              </Button>
            ))}
            <Button
              size="sm"
              className="h-9"
              disabled={loadingList || loadingContent}
              onClick={() => void refreshLogs()}
            >
              <RefreshCw
                className={cn('mr-1.5 h-3.5 w-3.5', (loadingList || loadingContent) && 'animate-spin')}
              />
              刷新
            </Button>
          </div>
        </div>
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className={selectedProcess?.error ? 'font-bold text-amber-700' : undefined}>
            {selectedProcess?.error ??
              (query.trim()
                ? `匹配 ${matchCount} 处，当前显示匹配行及原始行号`
                : '选择日志文件后显示完整内容')}
          </span>
          {truncated ? (
            <span className="font-bold text-amber-700">日志超过 10 MB，页面仅显示前 10 MB</span>
          ) : null}
        </div>
        <pre className="min-h-0 flex-1 overflow-auto rounded-lg bg-slate-950 p-4 font-mono text-xs leading-5 text-slate-100 selection:bg-amber-400/40">
          {loadingList || loadingContent
            ? '正在读取日志…'
            : visibleContent || (query.trim() ? '没有匹配的日志内容' : '暂无日志内容')}
        </pre>
      </div>
    </Modal>
  );
}
