'use client';

import { Button, Tooltip } from '@/components/ui';
import { ObjectTable } from '@/features/resource-center/components/resource-data-table';
import { ResourceDefinitionCard } from '@/features/resource-center/components/resource-definition-card';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import {
  type PaimonSnapshotLineageResponse,
  type PaimonTableDefinitionResponse,
  type PaimonTableFileContentResponse,
  type PaimonTableFilesResponse,
} from '@/shared/api';
import { formatBytes, formatDateTime } from '@/shared/domain/resource-format';
import { ChevronLeft, Eye, File, Folder } from 'lucide-react';
import { type ReactNode } from 'react';
import { toast } from '@/lib/toast';

export function SnapshotTable({
  rows,
  onOpenLineage,
  onOpenManifest,
}: {
  rows: Array<Record<string, unknown>>;
  onOpenLineage: (snapshotId: number) => void;
  onOpenManifest: (manifestListName: string) => void;
}) {
  return (
    <div className="w-full overflow-auto rounded-lg border border-border-subtle">
      <table className="w-full min-w-[71rem] table-fixed text-left text-xs">
        <colgroup>
          <col className="w-32" />
          <col className="w-48" />
          <col className="w-52" />
          <col className="w-[28rem]" />
          <col className="w-40" />
        </colgroup>
        <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
          <tr>
            <th className="px-3 py-2">
              <SnapshotColumnHeader title="快照" fields={['snapshot_id', 'schema_id', 'next_row_id']} />
            </th>
            <th className="px-3 py-2">
              <SnapshotColumnHeader
                title="提交信息"
                fields={['commit_kind', 'commit_user', 'commit_identifier']}
              />
            </th>
            <th className="px-3 py-2">
              <SnapshotColumnHeader
                title="记录统计"
                fields={['total_record_count', 'delta_record_count', 'changelog_record_count']}
              />
            </th>
            <th className="px-3 py-2">
              <SnapshotColumnHeader
                title="清单链路"
                fields={[
                  'base_manifest_list',
                  'delta_manifest_list',
                  'changelog_manifest_list',
                  'index_manifest',
                ]}
              />
            </th>
            <th className="px-3 py-2">
              <SnapshotColumnHeader title="提交时间" fields={['commit_time']} />
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border-subtle bg-white">
          {rows.map((row, index) => {
            const snapshotId = numberValue(row.snapshot_id);
            return (
              <tr key={snapshotId ?? index} className="align-top transition hover:bg-slate-50/70">
                <td className="space-y-1 px-3 py-3">
                  <SnapshotDetail
                    label="Snapshot"
                    field="snapshot_id"
                    value={`#${textValue(row.snapshot_id)}`}
                    emphasis
                  />
                  <SnapshotDetail label="Schema" field="schema_id" value={row.schema_id} />
                  <SnapshotDetail label="Next row" field="next_row_id" value={row.next_row_id} />
                </td>
                <td className="space-y-1 px-3 py-3">
                  <SnapshotDetail label="类型" field="commit_kind" value={row.commit_kind} emphasis />
                  <SnapshotDetail label="用户" field="commit_user" value={row.commit_user} />
                  <SnapshotDetail label="标识" field="commit_identifier" value={row.commit_identifier} />
                </td>
                <td className="space-y-1 px-3 py-3">
                  <SnapshotCount label="总记录" value={row.total_record_count} />
                  <SnapshotCount
                    label="本次增量"
                    value={row.delta_record_count}
                    snapshotId={snapshotId}
                    onOpen={onOpenLineage}
                  />
                  <SnapshotCount
                    label="变更日志"
                    value={row.changelog_record_count}
                    snapshotId={snapshotId}
                    onOpen={onOpenLineage}
                  />
                </td>
                <td className="space-y-1 px-3 py-3">
                  <SnapshotManifest label="Base" value={row.base_manifest_list} onOpen={onOpenManifest} />
                  <SnapshotManifest label="Delta" value={row.delta_manifest_list} onOpen={onOpenManifest} />
                  <SnapshotManifest
                    label="Changelog"
                    value={row.changelog_manifest_list}
                    onOpen={onOpenManifest}
                  />
                  {typeof row.index_manifest === 'string' && row.index_manifest ? (
                    <SnapshotManifest label="Index" value={row.index_manifest} onOpen={onOpenManifest} />
                  ) : null}
                </td>
                <td className="align-middle px-3 py-3 font-medium text-slate-700">
                  {formatMillis(row.commit_time)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SnapshotColumnHeader({ title, fields }: { title: string; fields: string[] }) {
  return (
    <div className="leading-tight">
      <div className="font-bold text-slate-600">{title}</div>
      <div className="mt-1 flex flex-wrap gap-x-1.5 gap-y-0.5 font-mono text-[9px] font-medium text-slate-400">
        {fields.map((field) => (
          <span key={field}>{field}</span>
        ))}
      </div>
    </div>
  );
}

function SnapshotCount({
  label,
  value,
  snapshotId,
  onOpen,
}: {
  label: string;
  value: unknown;
  snapshotId?: number;
  onOpen?: (snapshotId: number) => void;
}) {
  const interactive = Boolean(onOpen && snapshotId !== undefined && value !== null && value !== undefined);
  const content = (
    <div className="flex h-7 min-w-0 items-center justify-between gap-3 rounded px-1 leading-tight">
      <span className="shrink-0 font-semibold text-slate-500">{label}</span>
      <span
        className={cn(
          'min-w-0 truncate text-right font-mono font-bold text-slate-800',
          interactive && 'text-primary underline',
        )}
      >
        {textValue(value)}
      </span>
    </div>
  );
  return interactive ? (
    <Tooltip asChild content="查看增量清单与变更清单完整链路">
      <button
        type="button"
        className="block w-full rounded text-left transition hover:bg-primary/5"
        onClick={() => {
          if (onOpen && snapshotId !== undefined) onOpen(snapshotId);
        }}
      >
        {content}
      </button>
    </Tooltip>
  ) : (
    content
  );
}

function SnapshotManifest({
  label,
  value,
  onOpen,
}: {
  label: string;
  value: unknown;
  onOpen: (manifestListName: string) => void;
}) {
  const fileName = typeof value === 'string' ? value : '';
  return (
    <div className="grid h-7 grid-cols-[5rem_minmax(0,1fr)] items-center gap-2 rounded px-1">
      <div className="font-semibold text-slate-600">{label}</div>
      {fileName ? (
        <Tooltip asChild content={`查看 ${fileName}`}>
          <button
            type="button"
            className="block min-w-0 truncate text-left font-mono text-[11px] font-semibold text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary"
            onClick={() => onOpen(fileName)}
          >
            {fileName}
          </button>
        </Tooltip>
      ) : (
        <span className="text-slate-400">-</span>
      )}
    </div>
  );
}

function SnapshotDetail({
  label,
  field,
  value,
  emphasis = false,
}: {
  label: string;
  field: string;
  value: unknown;
  emphasis?: boolean;
}) {
  return (
    <div className="flex h-7 min-w-0 items-center justify-between gap-2 rounded px-1 leading-tight">
      <span className="shrink-0 font-semibold text-slate-500">{label}</span>
      <Tooltip asChild content={`${field}: ${textValue(value)}`}>
        <span
          className={cn(
            'min-w-0 truncate text-right font-mono font-semibold text-slate-700',
            emphasis && 'text-sm font-black text-slate-900',
          )}
        >
          {textValue(value)}
        </span>
      </Tooltip>
    </div>
  );
}

function textValue(value: unknown) {
  return value === null || value === undefined || value === '' ? '-' : String(value);
}

function numberValue(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function formatMillis(value: unknown) {
  const millis = validMillis(value);
  return millis === undefined ? '-' : formatDateTime(new Date(millis).toISOString());
}

function validMillis(value: unknown) {
  const millis = numberValue(value);
  if (millis === undefined || millis <= 0) return undefined;
  return Number.isNaN(new Date(millis).getTime()) ? undefined : millis;
}

export function DrilldownPanel({
  title,
  path,
  exitLabel,
  onBack,
  onExit,
  children,
}: {
  title: string;
  path: string;
  exitLabel?: string;
  onBack: () => void;
  onExit?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-slate-50 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <Button size="sm" variant="ghost" className="h-8 shrink-0 px-2" onClick={onBack}>
            <ChevronLeft className="h-3.5 w-3.5" />
            返回上一级
          </Button>
          <div className="min-w-0 border-l border-slate-200 pl-3">
            <div className="truncate text-sm font-bold text-slate-900">{title}</div>
            <Tooltip asChild content={path}>
              <div className="truncate font-mono text-[11px] font-semibold text-slate-400">{path}</div>
            </Tooltip>
          </div>
        </div>
        {onExit ? (
          <Button size="sm" variant="ghost" className="h-8 shrink-0" onClick={onExit}>
            {exitLabel}
          </Button>
        ) : null}
      </div>
      {children}
    </div>
  );
}

export function SnapshotLineagePanel({
  lineage,
  error,
  loading,
  onOpenFile,
}: {
  lineage?: PaimonSnapshotLineageResponse;
  error: unknown;
  loading: boolean;
  onOpenFile: (path: string) => void;
}) {
  if (loading) {
    return (
      <div className="flex min-h-[360px] items-center justify-center text-sm font-semibold text-slate-400">
        正在展开 Snapshot 清单链路...
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-lg border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
        {getErrorMessage(error, '读取 Snapshot 清单链路失败')}
      </div>
    );
  }
  if (!lineage) return null;

  const manifestLists = lineage.manifestLists ?? [];
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-slate-400">Snapshot</div>
            <div className="mt-1 font-mono text-lg font-black text-slate-900">#{lineage.snapshotId}</div>
            <div className="mt-1 text-xs font-semibold text-slate-500">
              {lineage.databaseName}.{lineage.tableName}
            </div>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
            <LineageMetric label="增量记录" value={lineage.deltaRecordCount} />
            <LineageMetric label="变更记录" value={lineage.changelogRecordCount} />
            <LineageMetric label="Manifest" value={lineage.manifestCount} />
            <LineageMetric label="数据文件" value={lineage.dataFileCount} />
          </div>
        </div>
      </div>

      {manifestLists.length ? (
        manifestLists.map((manifestList) => (
          <section
            key={`${manifestList.type}-${manifestList.fileName}`}
            className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-black tracking-wide',
                        manifestList.type === 'DELTA'
                          ? 'bg-blue-100 text-blue-700'
                          : 'bg-amber-100 text-amber-700',
                      )}
                    >
                      {manifestList.label}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-slate-500">
                      {manifestList.type === 'DELTA' ? 'deltaManifestList' : 'changelogManifestList'}
                    </span>
                    <span className="text-xs font-bold text-slate-500">Manifest List</span>
                  </div>
                  <div className="mt-1.5 break-all font-mono text-xs font-semibold text-slate-800">
                    {manifestList.fileName}
                  </div>
                </div>
                <div className="shrink-0 text-right text-[11px] font-semibold text-slate-500">
                  <div>
                    {manifestList.manifestCount ?? 0} 个 Manifest · {manifestList.dataFileCount ?? 0}{' '}
                    个数据文件
                  </div>
                  <div className="mt-0.5 text-slate-400">{formatBytes(manifestList.fileSize)}</div>
                </div>
              </div>
            </div>

            <div className="space-y-3 p-3">
              {(manifestList.manifests ?? []).length ? (
                (manifestList.manifests ?? []).map((manifest, manifestIndex) => (
                  <details
                    key={manifest.fileName}
                    className="group overflow-hidden rounded-lg border border-slate-200"
                    open={manifestIndex === 0}
                  >
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-white px-3 py-2.5 transition hover:bg-slate-50">
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Manifest
                        </div>
                        <Tooltip asChild content={manifest.fileName ?? '-'}>
                          <div className="truncate font-mono text-xs font-semibold text-slate-800">
                            {manifest.fileName}
                          </div>
                        </Tooltip>
                      </div>
                      <div className="shrink-0 text-right text-[11px] font-semibold text-slate-500">
                        <div>
                          新增 {manifest.addedFiles ?? 0} · 删除 {manifest.deletedFiles ?? 0}
                        </div>
                        <div className="mt-0.5 text-slate-400">
                          {manifest.dataFiles?.length ?? 0} 个文件 · {formatBytes(manifest.fileSize)}
                        </div>
                      </div>
                    </summary>
                    <div className="border-t border-slate-200 bg-slate-50/50 p-3">
                      {(manifest.dataFiles ?? []).length ? (
                        <ObjectTable
                          columns={[
                            'kind',
                            'partition',
                            'bucket',
                            'level',
                            'file_name',
                            'file_size',
                            'row_count',
                            'schema_id',
                            'sequence_range',
                            'external_path',
                            'extra_files',
                          ]}
                          rows={(manifest.dataFiles ?? []).map((file) => ({
                            kind: file.kind,
                            partition: file.partition,
                            bucket: file.bucket,
                            level: file.level,
                            file_name: file.fileName,
                            file_path: file.filePath,
                            file_size: formatBytes(file.fileSize),
                            row_count: file.rowCount,
                            schema_id: file.schemaId,
                            sequence_range:
                              file.minSequenceNumber === undefined && file.maxSequenceNumber === undefined
                                ? '-'
                                : `${file.minSequenceNumber ?? '-'} ~ ${file.maxSequenceNumber ?? '-'}`,
                            external_path: file.externalPath,
                            extra_files: file.extraFiles,
                          }))}
                          renderCell={(column, value, row) => {
                            if (column !== 'file_name' || typeof row.file_path !== 'string') return undefined;
                            return (
                              <Tooltip asChild content={`查看数据文件 ${String(value)}`}>
                                <button
                                  type="button"
                                  className="max-w-full truncate font-mono font-semibold text-primary underline decoration-primary/30 underline-offset-2 hover:decoration-primary"
                                  onClick={() => onOpenFile(row.file_path as string)}
                                >
                                  {String(value)}
                                </button>
                              </Tooltip>
                            );
                          }}
                        />
                      ) : (
                        <div className="px-3 py-6 text-center text-xs font-semibold text-slate-400">
                          该 Manifest 没有数据文件变更
                        </div>
                      )}
                    </div>
                  </details>
                ))
              ) : (
                <div className="px-3 py-8 text-center text-xs font-semibold text-slate-400">
                  该清单没有 Manifest
                </div>
              )}
            </div>
          </section>
        ))
      ) : (
        <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-12 text-center text-sm font-semibold text-slate-400">
          该 Snapshot 没有增量清单或变更清单
        </div>
      )}
    </div>
  );
}

function LineageMetric({ label, value }: { label: string; value?: number }) {
  return (
    <div>
      <div className="text-slate-400">{label}</div>
      <div className="mt-0.5 font-mono text-sm font-black text-slate-800">{value ?? '-'}</div>
    </div>
  );
}

export function TableDefinitionPanel({ definition }: { definition?: PaimonTableDefinitionResponse }) {
  if (!definition) {
    return (
      <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
        暂无表定义信息
      </div>
    );
  }
  const tableDefinition = definition;
  const options = Object.entries(definition.options ?? {}).map(([key, value]) => ({ key, value }));

  async function copySql() {
    try {
      await navigator.clipboard.writeText(tableDefinition.createTableSql ?? '');
      toast.success('表定义 SQL 已复制');
    } catch {
      toast.error('复制失败，请手动复制');
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <ResourceDefinitionCard
          label="表名"
          value={definition.qualifiedName || `${definition.databaseName}.${definition.tableName}`}
        />
        <ResourceDefinitionCard
          label="Schema"
          value={`ID ${definition.schemaId ?? '-'} / V${definition.schemaVersion ?? '-'}`}
        />
        <ResourceDefinitionCard label="主键" value={(definition.primaryKeys ?? []).join(', ') || '-'} />
        <ResourceDefinitionCard label="分区" value={(definition.partitionKeys ?? []).join(', ') || '-'} />
        <ResourceDefinitionCard
          label="Bucket"
          value={definition.numBuckets == null ? '-' : String(definition.numBuckets)}
        />
        <ResourceDefinitionCard label="Bucket Key" value={(definition.bucketKeys ?? []).join(', ') || '-'} />
        <ResourceDefinitionCard label="注释" value={definition.comment || '-'} className="md:col-span-2" />
      </div>

      <div className="rounded-lg border border-border-subtle bg-slate-950 shadow-sm">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-400">CREATE TABLE</div>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-slate-200 hover:bg-white/10 hover:text-white"
            onClick={copySql}
          >
            复制 SQL
          </Button>
        </div>
        <pre className="max-h-[360px] overflow-auto p-4 text-xs leading-5 text-slate-100">
          <code>{definition.createTableSql || '-- 暂无 DDL'}</code>
        </pre>
      </div>

      <div>
        <div className="mb-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">Options</div>
        {options.length ? (
          <ObjectTable columns={['key', 'value']} rows={options} />
        ) : (
          <div className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm font-medium text-slate-400">
            暂无 Options
          </div>
        )}
      </div>
    </div>
  );
}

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
