'use client';

import { useMemo, useState } from 'react';
import { ArrowUp, Clipboard, Download, Eye, File, Folder, RefreshCw } from 'lucide-react';
import { toast } from '@/lib/toast';
import { Badge, Button, Tooltip } from '@/components/ui';
import { TableEmpty, TableShell } from '@/components/data-display/table-shell';
import {
  downloadWorkspaceObjectStorageObject,
  previewWorkspaceObjectStorageObject,
  type ObjectStorageContentResponse,
  type ObjectStorageEntryResponse,
  useListWorkspaceObjectStorageObjects,
} from '@/shared/api';
import { downloadBlob } from '@/shared/browser/download';
import { formatBytes, formatDateTime } from '@/shared/domain/resource-format';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';

function normalizePathInput(value: string) {
  return value.trim().replaceAll('\\', '/').replace(/^\/+/, '');
}

function entryTypeLabel(entry: ObjectStorageEntryResponse) {
  return entry.type === 'directory' ? '目录' : '文件';
}

function copyText(value?: string) {
  if (!value) return;
  void navigator.clipboard.writeText(value).then(() => toast.success('已复制路径'));
}

function pathSegments(path: string) {
  const parts = path.split('/').filter(Boolean);
  return parts.map((part, index) => ({
    label: part,
    path: `${parts.slice(0, index + 1).join('/')}/`,
  }));
}

export function WorkspaceObjectStoragePanel() {
  const [path, setPath] = useState('');
  const [pathInput, setPathInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<ObjectStorageEntryResponse | null>(null);
  const [preview, setPreview] = useState<ObjectStorageContentResponse | null>(null);
  const [previewingPath, setPreviewingPath] = useState('');

  const objects = useListWorkspaceObjectStorageObjects(
    { path: path || undefined },
    { query: { staleTime: 15_000 } },
  );
  const entries = useMemo(() => objects.data?.entries ?? [], [objects.data?.entries]);
  const directories = entries.filter((entry) => entry.type === 'directory').length;
  const files = entries.filter((entry) => entry.type !== 'directory').length;
  const totalSize = entries.reduce((sum, entry) => sum + (entry.type === 'directory' ? 0 : entry.size ?? 0), 0);
  const selectedPath = selectedFile?.path ?? '';
  const breadcrumbs = pathSegments(path);

  function resetSelection() {
    setSelectedFile(null);
    setPreview(null);
    setPreviewingPath('');
  }

  function openDirectory(entry: ObjectStorageEntryResponse) {
    if (!entry.path) return;
    setPath(entry.path);
    setPathInput(entry.path);
    resetSelection();
  }

  function goParent() {
    const parent = objects.data?.parentPath ?? '';
    setPath(parent);
    setPathInput(parent);
    resetSelection();
  }

  function openPath(nextPath: string) {
    const normalized = normalizePathInput(nextPath);
    setPath(normalized);
    setPathInput(normalized);
    resetSelection();
  }

  async function handlePreview(entry: ObjectStorageEntryResponse) {
    if (!entry.path || entry.type === 'directory') return;
    setSelectedFile(entry);
    setPreviewingPath(entry.path);
    try {
      const result = await previewWorkspaceObjectStorageObject({ path: entry.path });
      setPreview(result);
    } catch (error) {
      setPreview(null);
      toast.error(getErrorMessage(error, '预览对象失败'));
    } finally {
      setPreviewingPath('');
    }
  }

  async function handleDownload(entry: ObjectStorageEntryResponse) {
    if (!entry.path || entry.type === 'directory') return;
    try {
      const blob = await downloadWorkspaceObjectStorageObject({ path: entry.path });
      downloadBlob(blob, entry.name || entry.path.split('/').pop() || 'download');
    } catch (error) {
      toast.error(getErrorMessage(error, '下载对象失败'));
    }
  }

  function openEntry(entry: ObjectStorageEntryResponse) {
    if (entry.type === 'directory') openDirectory(entry);
    else void handlePreview(entry);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 border border-border-subtle bg-white px-5 py-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="text-base font-bold text-foreground">工作空间文件</div>
          <div className="mt-1 text-sm text-muted-foreground">浏览当前工作空间在内置 RustFS 中的资源文件。</div>
        </div>
        <Button
          onClick={() => void objects.refetch()}
          disabled={objects.isFetching}
          className="h-9 px-4 text-xs font-bold"
        >
          <RefreshCw className={cn('h-4 w-4', objects.isFetching && 'animate-spin')} />
          刷新
        </Button>
      </div>

      <div className="min-h-[620px] border border-border-subtle bg-white">
        <div className="space-y-3 border-b border-border-subtle p-4">
          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto]">
            <label className="block">
              <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Prefix</span>
              <input
                value={pathInput}
                onChange={(event) => setPathInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') openPath(pathInput);
                }}
                placeholder="目录前缀"
                className="h-9 w-full rounded-lg border border-border bg-white px-3 font-mono text-xs outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
              />
            </label>
            <Button className="self-end" onClick={() => openPath(pathInput)}>打开</Button>
            <Button className="self-end" onClick={goParent}>
              <ArrowUp className="h-4 w-4" />
              上级
            </Button>
          </div>

          <div className="flex min-h-9 flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-slate-50/70 px-3 py-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1 font-mono text-xs">
              <button type="button" className="font-black text-primary" onClick={() => openPath('')}>
                工作空间
              </button>
              {breadcrumbs.map((segment) => (
                <span key={segment.path} className="flex items-center gap-1">
                  <span className="text-slate-400">/</span>
                  <button type="button" className="font-semibold text-slate-700 hover:text-primary" onClick={() => openPath(segment.path)}>
                    {segment.label}
                  </button>
                </span>
              ))}
            </div>
            <div className="shrink-0 text-xs font-semibold text-slate-500">
              {directories} 目录 / {files} 文件 / {formatBytes(totalSize)}
            </div>
          </div>
        </div>

        <TableShell className="rounded-none border-x-0 border-b-0 shadow-none">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-border-subtle bg-slate-50/80 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">名称</th>
                <th className="w-28 px-5 py-3 font-semibold">类型</th>
                <th className="w-32 px-5 py-3 font-semibold">大小</th>
                <th className="w-44 px-5 py-3 font-semibold">更新时间</th>
                <th className="w-36 px-5 py-3 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody>
              {objects.isLoading ? (
                <TableEmpty colSpan={5} message="对象列表加载中..." />
              ) : entries.length ? (
                entries.map((entry) => {
                  const isDirectory = entry.type === 'directory';
                  const selected = selectedPath === entry.path;
                  return (
                    <tr
                      key={entry.path}
                      className={cn('cursor-pointer border-b border-border-subtle last:border-0 hover:bg-slate-50/80', selected && 'bg-primary/5')}
                      onClick={() => openEntry(entry)}
                    >
                      <td className="max-w-xl px-5 py-3">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            openEntry(entry);
                          }}
                          className="flex min-w-0 items-center gap-2 text-left"
                        >
                          {isDirectory ? <Folder className="h-4 w-4 shrink-0 text-amber-500" /> : <File className="h-4 w-4 shrink-0 text-slate-500" />}
                          <span className="truncate font-semibold text-foreground">{entry.name ?? '-'}</span>
                        </button>
                        <div className="mt-1 truncate font-mono text-[11px] text-muted-foreground">{entry.path}</div>
                      </td>
                      <td className="px-5 py-3" onClick={(event) => event.stopPropagation()}>
                        <Badge tone={isDirectory ? 'warning' : 'neutral'}>{entryTypeLabel(entry)}</Badge>
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-muted-foreground">{isDirectory ? '-' : formatBytes(entry.size)}</td>
                      <td className="px-5 py-3 text-xs text-muted-foreground">{formatDateTime(entry.lastModified)}</td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-1.5">
                          {!isDirectory ? (
                            <>
                              <Tooltip content="预览">
                                <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="预览" onClick={() => void handlePreview(entry)}>
                                  <Eye className="h-4 w-4" />
                                </Button>
                              </Tooltip>
                              <Tooltip content="下载">
                                <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="下载" onClick={() => void handleDownload(entry)}>
                                  <Download className="h-4 w-4" />
                                </Button>
                              </Tooltip>
                              <Tooltip content="复制路径">
                                <Button size="icon" variant="ghost" className="h-8 w-8" aria-label="复制路径" onClick={() => copyText(entry.uri ?? entry.path)}>
                                  <Clipboard className="h-4 w-4" />
                                </Button>
                              </Tooltip>
                            </>
                          ) : (
                            <Button size="sm" variant="ghost" onClick={() => openDirectory(entry)}>进入</Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <TableEmpty colSpan={5} message="当前路径暂无对象。" />
              )}
            </tbody>
          </table>
        </TableShell>

        {selectedFile ? (
          <div className="border-t border-border-subtle bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-black text-slate-900">{selectedFile.name}</div>
                <div className="mt-1 truncate font-mono text-[11px] text-muted-foreground">{selectedFile.uri}</div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => copyText(selectedFile.uri)}>
                  <Clipboard className="h-4 w-4" />
                  复制 S3
                </Button>
                <Button size="sm" onClick={() => void handleDownload(selectedFile)}>
                  <Download className="h-4 w-4" />
                  下载
                </Button>
              </div>
            </div>
            <div className="overflow-hidden rounded-lg border border-border bg-slate-950">
              <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">预览</span>
                {preview?.truncated ? <Badge tone="warning">已截断</Badge> : null}
              </div>
              <pre className="h-[300px] overflow-auto p-4 font-mono text-xs leading-5 text-slate-100">
                {previewingPath ? '加载预览中...' : preview?.viewable ? preview.content : preview?.message || '选择文件后查看文本预览'}
              </pre>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
