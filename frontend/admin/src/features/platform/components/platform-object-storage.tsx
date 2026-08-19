'use client';

import { useMemo, useState } from 'react';
import { ArrowUp, Clipboard, Download, Eye, File, Folder, RefreshCw, Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Button, SectionCard, SectionHeader } from '@/components/ui';
import { TableEmpty, TableShell } from '@/components/data-display/table-shell';
import {
  getDownloadPlatformObjectStorageObjectUrl,
  previewPlatformObjectStorageObject,
  type ObjectStorageContentResponse,
  type ObjectStorageEntryResponse,
  useDeletePlatformObjectStorageObject,
  useListPlatformObjectStorageBuckets,
  useListPlatformObjectStorageObjects,
  uploadPlatformObjectStorageFile,
} from '@/shared/api';
import { formatBytes, formatDateTime } from '@/shared/domain/resource-format';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';

const BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? '';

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

function getDownloadUrl(bucket: string, path: string) {
  return `${BASE_URL}${getDownloadPlatformObjectStorageObjectUrl({ bucket, path })}`;
}

function pathSegments(path: string) {
  const parts = path.split('/').filter(Boolean);
  return parts.map((part, index) => ({
    label: part,
    path: `${parts.slice(0, index + 1).join('/')}/`,
  }));
}

export function PlatformObjectStorage() {
  const [bucket, setBucket] = useState('');
  const [path, setPath] = useState('');
  const [pathInput, setPathInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<ObjectStorageEntryResponse | null>(null);
  const [preview, setPreview] = useState<ObjectStorageContentResponse | null>(null);
  const [previewingPath, setPreviewingPath] = useState('');
  const [pendingDelete, setPendingDelete] = useState<ObjectStorageEntryResponse | null>(null);
  const [pendingUpload, setPendingUpload] = useState<{ file: globalThis.File; path: string; overwrite: boolean } | null>(null);
  const [uploading, setUploading] = useState(false);

  const buckets = useListPlatformObjectStorageBuckets({ query: { staleTime: 30_000 } });
  const bucketOptions = useMemo(
    () => (buckets.data ?? [])
      .map((item) => item.bucket)
      .filter((name): name is string => Boolean(name))
      .map((name) => ({ label: name, value: name })),
    [buckets.data],
  );
  const selectedBucket = bucketOptions.some((option) => option.value === bucket) ? bucket : '';
  const objects = useListPlatformObjectStorageObjects(
    { bucket: selectedBucket || undefined, path: path || undefined },
    { query: { enabled: Boolean(selectedBucket), staleTime: 15_000 } },
  );
  const deleteObject = useDeletePlatformObjectStorageObject();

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
    setPendingDelete(null);
    setPendingUpload(null);
  }

  function handleBucketChange(value: string) {
    setBucket(value);
    setPath('');
    setPathInput('');
    resetSelection();
  }

  function closeBucket() {
    setBucket('');
    setPath('');
    setPathInput('');
    resetSelection();
  }

  function openDirectory(entry: ObjectStorageEntryResponse) {
    if (!entry.path) return;
    setPath(entry.path);
    setPathInput(entry.path);
    resetSelection();
  }

  function goParent() {
    if (!path) {
      closeBucket();
      return;
    }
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
    if (!selectedBucket || !entry.path || entry.type === 'directory') return;
    setSelectedFile(entry);
    setPendingDelete(null);
    setPreviewingPath(entry.path);
    try {
      const result = await previewPlatformObjectStorageObject({ bucket: selectedBucket, path: entry.path });
      setPreview(result);
    } catch (error) {
      setPreview(null);
      toast.error(getErrorMessage(error, '预览对象失败'));
    } finally {
      setPreviewingPath('');
    }
  }

  async function handleDelete() {
    if (!selectedBucket || !pendingDelete?.path) return;
    try {
      await deleteObject.mutateAsync({ params: { bucket: selectedBucket, path: pendingDelete.path } });
      toast.success(`对象「${pendingDelete.name ?? pendingDelete.path}」已删除`);
      if (selectedFile?.path === pendingDelete.path) {
        setSelectedFile(null);
        setPreview(null);
      }
      setPendingDelete(null);
      await objects.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除对象失败'));
    }
  }

  function selectUpload(file?: globalThis.File) {
    if (!file || !selectedBucket) return;
    const targetPath = `${path}${file.name}`;
    const overwrite = entries.some((entry) => entry.type !== 'directory' && entry.path === targetPath);
    setPendingDelete(null);
    setPendingUpload({ file, path: targetPath, overwrite });
  }

  async function handleUpload() {
    if (!selectedBucket || !pendingUpload) return;
    setUploading(true);
    try {
      await uploadPlatformObjectStorageFile({
        bucket: selectedBucket,
        path: pendingUpload.path,
        file: pendingUpload.file,
        overwrite: pendingUpload.overwrite,
      });
      toast.success(pendingUpload.overwrite
        ? `对象「${pendingUpload.file.name}」已替换`
        : `对象「${pendingUpload.file.name}」已上传`);
      setPendingUpload(null);
      resetSelection();
      await objects.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, pendingUpload.overwrite ? '替换对象失败' : '上传对象失败'));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="max-w-7xl space-y-4">
      <SectionHeader
        title="对象存储"
        description="按 Bucket 和路径浏览内置 RustFS 对象。"
        action={
          <Button
            onClick={() => {
              void buckets.refetch();
              if (selectedBucket) void objects.refetch();
            }}
            disabled={buckets.isFetching || objects.isFetching}
            className="h-9 px-4 text-xs font-bold"
          >
            <RefreshCw className={cn('h-4 w-4', (buckets.isFetching || objects.isFetching) && 'animate-spin')} />
            刷新
          </Button>
        }
      />

      <div className="min-h-[620px]">
        <SectionCard title="Objects" className="overflow-visible">
          {selectedBucket ? (
            <div className="space-y-3 p-4">
              <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_auto]">
                <label className="block">
                  <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Prefix</span>
                  <input
                    value={pathInput}
                    onChange={(event) => setPathInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') openPath(pathInput);
                    }}
                    placeholder="flink-jars/system/"
                    className="h-9 w-full rounded-lg border border-border bg-white px-3 font-mono text-xs outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                  />
                </label>
                <Button className="self-end" onClick={() => openPath(pathInput)}>打开</Button>
                <Button className="self-end" onClick={goParent}>
                  <ArrowUp className="h-4 w-4" />
                  上级
                </Button>
              </div>

              <div className="flex justify-end">
                <label className={cn(
                  'inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border bg-white px-4 text-xs font-bold transition hover:bg-slate-50',
                  uploading && 'pointer-events-none opacity-50',
                )}>
                  <Upload className="h-4 w-4" />
                  上传到当前目录
                  <input
                    type="file"
                    className="hidden"
                    disabled={uploading}
                    onChange={(event) => {
                      selectUpload(event.currentTarget.files?.[0]);
                      event.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>

              <div className="flex min-h-9 flex-wrap items-center justify-between gap-3 rounded-lg border border-border-subtle bg-slate-50/70 px-3 py-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1 font-mono text-xs">
                  <button type="button" className="font-black text-primary" onClick={closeBucket}>
                    Buckets
                  </button>
                  <span className="text-slate-400">/</span>
                  <button type="button" className="font-black text-primary" onClick={() => openPath('')}>
                    {selectedBucket}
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
          ) : null}

          <TableShell className="rounded-none border-x-0 border-b-0 shadow-none">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-border-subtle bg-slate-50/80 text-xs font-semibold text-slate-500">
                <tr>
                  <th className="px-5 py-3 font-semibold">名称</th>
                  <th className="w-28 px-5 py-3 font-semibold">类型</th>
                  <th className="w-32 px-5 py-3 font-semibold">大小</th>
                  <th className="w-44 px-5 py-3 font-semibold">更新时间</th>
                  <th className="w-40 px-5 py-3 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody>
                {!selectedBucket ? (
                  buckets.isLoading ? (
                    <TableEmpty colSpan={5} message="Bucket 加载中..." />
                  ) : bucketOptions.length ? (
                    bucketOptions.map((option) => {
                      const createdAt = buckets.data?.find((item) => item.bucket === option.value)?.createdAt;
                      return (
                        <tr key={option.value} className="border-b border-border-subtle last:border-0 hover:bg-slate-50/80">
                          <td className="max-w-xl px-5 py-3">
                            <button
                              type="button"
                              onClick={() => handleBucketChange(option.value)}
                              className="flex min-w-0 items-center gap-2 text-left"
                            >
                              <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                              <span className="truncate font-semibold text-foreground">{option.label}</span>
                            </button>
                            <div className="mt-1 truncate font-mono text-[11px] text-muted-foreground">s3://{option.value}/</div>
                          </td>
                          <td className="px-5 py-3">
                            <Badge tone="warning">Bucket</Badge>
                          </td>
                          <td className="px-5 py-3 font-mono text-xs text-muted-foreground">-</td>
                          <td className="px-5 py-3 text-xs text-muted-foreground">{formatDateTime(createdAt)}</td>
                          <td className="px-5 py-3 text-right">
                            <Button size="sm" variant="ghost" onClick={() => handleBucketChange(option.value)}>进入</Button>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <TableEmpty colSpan={5} message="暂无 Bucket。" />
                  )
                ) : objects.isLoading ? (
                  <TableEmpty colSpan={5} message="对象列表加载中..." />
                ) : entries.length ? (
                  entries.map((entry) => {
                    const isDirectory = entry.type === 'directory';
                    const selected = selectedPath === entry.path;
                    const deleting = pendingDelete?.path === entry.path;
                    const protectedSystemObject = Boolean(entry.systemBuiltIn);
                    return (
                      <tr
                        key={entry.path}
                        className={cn(
                          'border-b border-border-subtle last:border-0 hover:bg-slate-50/80',
                          selected && 'bg-primary/5',
                          deleting && 'bg-rose-50/70',
                        )}
                      >
                        <td className="max-w-xl px-5 py-3">
                          <button
                            type="button"
                            onClick={() => (isDirectory ? openDirectory(entry) : void handlePreview(entry))}
                            className="flex min-w-0 items-center gap-2 text-left"
                          >
                            {isDirectory ? <Folder className="h-4 w-4 shrink-0 text-amber-500" /> : <File className="h-4 w-4 shrink-0 text-slate-500" />}
                            <span className="truncate font-semibold text-foreground">{entry.name ?? '-'}</span>
                            {protectedSystemObject ? <Badge tone="info" className="shrink-0 text-[10px]">系统</Badge> : null}
                          </button>
                          <div className="mt-1 truncate font-mono text-[11px] text-muted-foreground">{entry.path}</div>
                        </td>
                        <td className="px-5 py-3">
                          <Badge tone={isDirectory ? 'warning' : 'neutral'}>{entryTypeLabel(entry)}</Badge>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs text-muted-foreground">{isDirectory ? '-' : formatBytes(entry.size)}</td>
                        <td className="px-5 py-3 text-xs text-muted-foreground">{formatDateTime(entry.lastModified)}</td>
                        <td className="px-5 py-3">
                          <div className="flex justify-end gap-1.5">
                            {!isDirectory ? (
                              <>
                                <Button size="icon" variant="ghost" className="h-8 w-8" title="预览" onClick={() => void handlePreview(entry)}>
                                  <Eye className="h-4 w-4" />
                                </Button>
                                <Button size="icon" variant="ghost" className="h-8 w-8" title="下载" onClick={() => window.open(getDownloadUrl(selectedBucket, entry.path ?? ''), '_blank')}>
                                  <Download className="h-4 w-4" />
                                </Button>
                                <Button size="icon" variant="ghost" className="h-8 w-8" title="复制路径" onClick={() => copyText(entry.uri ?? entry.path)}>
                                  <Clipboard className="h-4 w-4" />
                                </Button>
                                <Button size="icon" variant="ghost" className="h-8 w-8" title={protectedSystemObject ? '系统内置对象不可删除' : '删除'} disabled={protectedSystemObject} onClick={() => setPendingDelete(entry)}>
                                  <Trash2 className="h-4 w-4 text-rose-500" />
                                </Button>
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

          {pendingDelete ? (
            <div className="flex items-center justify-between gap-4 border-t border-rose-200 bg-rose-50 px-5 py-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-rose-700">确认删除对象</div>
                <div className="mt-0.5 truncate font-mono text-xs text-rose-700/80">s3://{selectedBucket}/{pendingDelete.path}</div>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" onClick={() => setPendingDelete(null)}>取消</Button>
                <Button size="sm" disabled={deleteObject.isPending} className="border-rose-700 bg-rose-600 text-white hover:bg-rose-500 hover:text-white" onClick={() => void handleDelete()}>
                  删除
                </Button>
              </div>
            </div>
          ) : null}

          {pendingUpload ? (
            <div className="flex items-center justify-between gap-4 border-t border-sky-200 bg-sky-50 px-5 py-3">
              <div className="min-w-0">
                <div className="text-sm font-bold text-sky-800">
                  {pendingUpload.overwrite ? '确认替换同名对象' : '确认上传对象'}
                </div>
                <div className="mt-0.5 truncate font-mono text-xs text-sky-700/80">
                  s3://{selectedBucket}/{pendingUpload.path} · {formatBytes(pendingUpload.file.size)}
                </div>
                {pendingUpload.overwrite ? (
                  <div className="mt-1 text-xs font-semibold text-amber-700">替换会立即覆盖当前对象，请确认 JAR 与当前 Flink/Paimon 版本兼容。</div>
                ) : null}
              </div>
              <div className="flex shrink-0 gap-2">
                <Button size="sm" disabled={uploading} onClick={() => setPendingUpload(null)}>取消</Button>
                <Button size="sm" disabled={uploading} onClick={() => void handleUpload()}>
                  <Upload className="h-4 w-4" />
                  {uploading ? '上传中...' : pendingUpload.overwrite ? '确认替换' : '确认上传'}
                </Button>
              </div>
            </div>
          ) : null}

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
                  <Button size="sm" onClick={() => window.open(getDownloadUrl(selectedBucket, selectedFile.path ?? ''), '_blank')}>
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
                <pre className="h-[260px] overflow-auto p-4 font-mono text-xs leading-5 text-slate-100">
                  {previewingPath ? '加载预览中...' : preview?.viewable ? preview.content : preview?.message || '选择文件后查看文本预览'}
                </pre>
              </div>
            </div>
          ) : null}
        </SectionCard>
      </div>
    </div>
  );
}
