'use client';

import { Badge,Button,Modal } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import { useListFlinkRuntimeReferences,type FlinkRuntimeResponse } from '@/shared/api';
import { jobStatusLabel,jobStatusTone,jobTypeLabel } from '@/shared/domain/job-labels';
import Link from 'next/link';
import { useState } from 'react';

export function RuntimeReferencesModal({
  runtime,
  deleting,
  busy,
  onClose,
  onDelete,
}: {
  runtime: FlinkRuntimeResponse;
  deleting: boolean;
  busy: boolean;
  onClose: () => void;
  onDelete: () => Promise<boolean>;
}) {
  const [search, setSearch] = useState('');
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const references = useListFlinkRuntimeReferences(runtime.id!, {
    page,
    size: 20,
    keyword: keyword || undefined,
  });
  const total = references.data?.pagination?.total ?? 0;
  const pages = Math.max(1, references.data?.pagination?.pages ?? 1);
  const deleteDisabled =
    busy || references.isFetching || references.isError || !references.data || total > 0 || Boolean(keyword);

  function searchReferences() {
    setPage(1);
    setKeyword(search.trim());
  }

  function refreshAllReferences() {
    setSearch('');
    setKeyword('');
    setPage(1);
    if (!keyword && page === 1) void references.refetch();
  }

  async function deleteRuntime() {
    if (!(await onDelete())) void references.refetch();
  }

  return (
    <Modal
      open
      title={`${deleting ? '删除运行时' : '引用作业'} · ${runtime.clusterName}`}
      size="xl"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      showSubmit={deleting}
      submitLabel="删除运行时"
      cancelLabel="关闭"
      disabled={busy}
      submitDisabled={deleteDisabled}
      submitLoading={busy}
      submitClassName="border-rose-750 bg-rose-600 text-white hover:bg-rose-500 hover:text-white"
      onSubmit={deleteRuntime}
    >
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          以下作业当前绑定此运行时，包括未运行的作业。打开作业修改运行时并保存，或删除不再需要的作业后，再刷新检查。
        </p>
        <div className="flex gap-2">
          <input
            aria-label="搜索引用作业"
            placeholder="作业名称或 ID"
            maxLength={128}
            value={search}
            className="min-w-0 flex-1 rounded-lg border border-border px-3 py-2 text-sm"
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                searchReferences();
              }
            }}
          />
          <Button type="button" onClick={searchReferences}>
            搜索
          </Button>
          <Button type="button" disabled={references.isFetching} onClick={refreshAllReferences}>
            刷新全部
          </Button>
        </div>
        {references.isError ? (
          <p role="alert" className="text-sm text-red-600">
            {getErrorMessage(references.error, '引用作业加载失败，请重试')}
          </p>
        ) : references.isFetching ? (
          <p className="text-sm text-muted-foreground">正在检查引用…</p>
        ) : (
          <>
            <p className="text-sm">
              {keyword ? '搜索匹配' : '当前引用'}：{total} 个作业
              {deleting && total > 0 ? '，请先解除引用。' : ''}
            </p>
            <div className="max-h-80 overflow-auto rounded-lg border border-border">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="p-2">ID</th>
                    <th className="p-2">作业名称</th>
                    <th className="p-2">类型</th>
                    <th className="p-2">状态</th>
                    <th className="p-2">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {references.data?.list?.map((job) => (
                    <tr key={job.id} className="border-t border-border">
                      <td className="p-2">{job.id}</td>
                      <td className="max-w-sm break-words p-2">{job.jobName}</td>
                      <td className="p-2">{jobTypeLabel(job.jobType)}</td>
                      <td className="p-2">
                        <Badge tone={jobStatusTone(job.status)}>{jobStatusLabel(job.status)}</Badge>
                      </td>
                      <td className="whitespace-nowrap p-2">
                        <Link
                          className="text-primary underline"
                          target="_blank"
                          rel="noopener noreferrer"
                          href={`/development?view=develop&jobId=${job.id}`}
                        >
                          打开作业
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {total === 0 && (
                <p className="p-4 text-sm text-muted-foreground">
                  {keyword ? '没有匹配作业；清除搜索可查看全部引用。' : '没有作业引用此运行时。'}
                </p>
              )}
            </div>
          </>
        )}
        <div className="flex items-center justify-end gap-3 text-sm">
          <Button
            type="button"
            disabled={page <= 1 || references.isFetching}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </Button>
          <span>
            {page} / {pages}
          </span>
          <Button
            type="button"
            disabled={page >= pages || references.isFetching}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </Button>
        </div>
        {deleting && (
          <p className="text-xs text-muted-foreground">
            删除前会再次检查引用及 Session 状态。此操作不会替你删除作业。
          </p>
        )}
      </div>
    </Modal>
  );
}
