'use client';

import { Button, Tooltip } from '@/components/ui';
import { ObjectTable } from '@/features/resource-center/components/resource-data-table';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import type { PaimonTableFileContentResponse, PaimonTableFilesResponse } from '@/shared/api';
import { formatBytes, formatDateTime } from '@/shared/domain/resource-format';
import { ChevronLeft, Eye, File, Folder } from 'lucide-react';

export function TableFilesPanel({
  files,
  loading,
  onChangePath,
  onChangePage,
  onOpenFile,
}: {
  files?: PaimonTableFilesResponse;
  loading: boolean;
  onChangePath: (path: string) => void;
  onChangePage: (page: number) => void;
  onOpenFile: (path: string) => void;
}) {
  const entries = files?.entries ?? [];
  const currentPath = files?.currentPath ?? '';

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
        <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Table Path</div>
        <Tooltip asChild content={files?.tablePath}>
          <div className="mt-1 truncate font-mono text-xs font-semibold text-slate-700">
            {files?.tablePath || '-'}
          </div>
        </Tooltip>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-white p-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">当前目录</div>
          <div className="mt-1 truncate font-mono text-xs font-bold text-slate-800">{currentPath || '/'}</div>
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="h-8 shrink-0"
          disabled={!currentPath || loading}
          onClick={() => onChangePath(files?.parentPath ?? '')}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          返回上级
        </Button>
      </div>

      {entries.length ? (
        <div className="overflow-auto rounded-lg border border-border-subtle">
          <table className="w-full table-fixed text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
              <tr>
                <th className="w-[30%] px-3 py-2 font-bold">名称</th>
                <th className="w-16 px-3 py-2 font-bold">类型</th>
                <th className="w-24 px-3 py-2 font-bold">大小</th>
                <th className="w-40 px-3 py-2 font-bold">修改时间</th>
                <th className="w-[30%] px-3 py-2 font-bold">路径</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle bg-white">
              {entries.map((entry) => {
                const isDirectory = entry.type === 'directory';
                const previewable = !isDirectory && isPreviewablePaimonFile(entry.path ?? entry.name ?? '');
                return (
                  <tr
                    key={entry.path}
                    className={cn((isDirectory || previewable) && 'cursor-pointer hover:bg-slate-50')}
                    onClick={() => {
                      if (isDirectory) onChangePath(entry.path ?? '');
                      else if (previewable) onOpenFile(entry.path ?? '');
                    }}
                  >
                    <Tooltip asChild content={entry.name ?? '-'}>
                      <td className="min-w-0 px-3 py-2 font-bold text-slate-800">
                        <span className="flex min-w-0 items-center gap-2 overflow-hidden">
                          {isDirectory ? (
                            <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                          ) : (
                            <File className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                          {previewable ? (
                            <Eye
                              className="h-3.5 w-3.5 shrink-0 text-blue-500"
                              aria-label="可点击查看文件内容"
                            />
                          ) : null}
                          <span className="truncate">{entry.name ?? '-'}</span>
                        </span>
                      </td>
                    </Tooltip>
                    <td className="px-3 py-2 font-medium text-slate-600">{isDirectory ? '目录' : '文件'}</td>
                    <td className="px-3 py-2 font-medium text-slate-600">
                      {isDirectory ? '-' : formatBytes(entry.size)}
                    </td>
                    <td className="px-3 py-2 font-medium text-slate-600">
                      {formatDateTime(entry.lastModified)}
                    </td>
                    <Tooltip asChild content={entry.path ?? ''}>
                      <td className="truncate px-3 py-2 font-mono text-[11px] font-medium text-slate-500">
                        {entry.path ?? '-'}
                      </td>
                    </Tooltip>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
          {loading ? '正在读取目录...' : '当前目录暂无文件'}
        </div>
      )}

      {(files?.page ?? 1) > 1 || files?.hasMore ? (
        <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <span className="text-xs font-semibold text-slate-500">
            第 {files?.page ?? 1} 页，每页 {files?.pageSize ?? 200} 项
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={loading || (files?.page ?? 1) <= 1}
              onClick={() => onChangePage((files?.page ?? 1) - 1)}
            >
              上一页
            </Button>
            <Button
              size="sm"
              disabled={loading || !files?.hasMore}
              onClick={() => onChangePage((files?.page ?? 1) + 1)}
            >
              下一页
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function FileContentPreview({
  content,
  error,
  loading,
  onOpenFile,
}: {
  content?: PaimonTableFileContentResponse;
  error?: unknown;
  loading: boolean;
  onOpenFile: (path: string) => void;
}) {
  if (loading) {
    return (
      <div className="flex min-h-[360px] items-center justify-center rounded-lg border border-border-subtle bg-slate-50 px-4 py-6 text-sm font-medium text-slate-500">
        正在读取文件内容...
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex min-h-[360px] items-center justify-center rounded-lg border border-rose-100 bg-rose-50 px-4 py-6 text-sm font-semibold text-rose-700">
        文件预览失败：{getErrorMessage(error, '服务器内部错误')}
      </div>
    );
  }
  if (!content) {
    return (
      <div className="flex min-h-[360px] items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm font-medium text-slate-400">
        暂无文件内容。
      </div>
    );
  }
  const structuredRows = content.rows ?? [];
  const structuredColumns = content.columns ?? [];
  return (
    <div className="flex min-h-[480px] flex-col overflow-hidden rounded-lg border border-border-subtle bg-white">
      <div className="flex flex-col gap-2 border-b border-border-subtle px-4 py-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-slate-900">{content.name || content.path}</div>
          <div className="mt-1 flex flex-wrap gap-2 text-[11px] font-semibold text-slate-400">
            <span>{formatBytes(content.size)}</span>
            <span>{content.contentType || 'unknown'}</span>
            {content.truncated ? (
              <span>{structuredColumns.length ? content.message || '已截断显示' : '已截断显示前 256KB'}</span>
            ) : null}
          </div>
        </div>
      </div>
      {structuredColumns.length ? (
        <div className="min-h-0 flex-1 overflow-auto p-4">
          <ObjectTable
            columns={structuredColumns}
            rows={structuredRows}
            renderCell={(column, value, row) => {
              const childPath = paimonChildFilePath(content.contentType, column, value, row);
              if (!childPath) return undefined;
              return (
                <Tooltip asChild content={`继续查看 ${String(value)}`}>
                  <button
                    type="button"
                    className="max-w-full truncate font-mono font-semibold text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary"
                    onClick={() => onOpenFile(childPath)}
                  >
                    {String(value)}
                  </button>
                </Tooltip>
              );
            }}
          />
        </div>
      ) : content.viewable ? (
        <pre className="min-h-0 flex-1 overflow-auto bg-slate-950 p-4 text-xs leading-5 text-slate-100">
          <code>{content.content || ''}</code>
        </pre>
      ) : (
        <div className="px-4 py-10 text-center text-sm font-medium text-slate-400">
          {content.message || '当前文件不是可直接预览的文本文件'}
        </div>
      )}
    </div>
  );
}

function paimonChildFilePath(
  contentType: string | undefined,
  column: string,
  value: unknown,
  row: Record<string, unknown>,
) {
  if (column !== 'file_name' || typeof value !== 'string' || !value) return '';
  if (contentType === 'application/x-paimon-manifest-list') return `manifest/${value}`;
  if (contentType === 'application/x-paimon-index-manifest') return `index/${value}`;
  if (contentType === 'application/x-paimon-manifest' && typeof row.file_path === 'string')
    return row.file_path;
  return '';
}

function isPreviewablePaimonFile(fileName: string) {
  const normalizedPath = fileName.toLowerCase();
  const normalizedName = normalizedPath.split('/').pop() ?? '';
  return (
    normalizedName.endsWith('.parquet.index') ||
    normalizedName.endsWith('.parquet') ||
    normalizedName.endsWith('.json') ||
    normalizedName.endsWith('.txt') ||
    normalizedName.endsWith('.csv') ||
    normalizedName.endsWith('.log') ||
    normalizedName.endsWith('.yaml') ||
    normalizedName.endsWith('.yml') ||
    (normalizedPath.startsWith('schema/') && /^schema-\d+$/.test(normalizedName)) ||
    (normalizedPath.startsWith('snapshot/') && /^snapshot-\d+$/.test(normalizedName)) ||
    (normalizedPath.startsWith('snapshot/') &&
      (normalizedName === 'latest' || normalizedName === 'earliest')) ||
    (normalizedPath.startsWith('consumer/') && normalizedName.startsWith('consumer-')) ||
    (normalizedPath.startsWith('manifest/') && normalizedName.startsWith('manifest-')) ||
    (normalizedPath.startsWith('manifest/') && normalizedName.startsWith('index-manifest-')) ||
    (normalizedPath.startsWith('index/') && normalizedName.startsWith('index-'))
  );
}
