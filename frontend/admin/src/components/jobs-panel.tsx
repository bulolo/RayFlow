'use client';

import { useMemo, useState, useEffect } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import {
  type FlinkCluster,
  type FlinkJob,
  useListFlinkClusters,
  useListFlinkJobs,
} from '@/lib/sdk';
import { getToken } from '@/lib/auth';
import { Badge, Button, Card, Field, Modal } from '@/components/ui';
import { DataTable } from '@/components/data-table';
import { fallbackJobs, statusTone } from '@/lib/mock';
import type { ExtendedFlinkJob } from '@/types/extended';

function normalizeJobs(data: { records?: ExtendedFlinkJob[] } | ExtendedFlinkJob[] | undefined) {
  if (Array.isArray(data)) return data;
  return (data?.records ?? []) as ExtendedFlinkJob[];
}

export function JobsPanel() {
  const [hasToken, setHasToken] = useState(false);

  useEffect(() => {
    setHasToken(Boolean(getToken()));
    const syncToken = () => setHasToken(Boolean(getToken()));
    window.addEventListener('storage', syncToken);
    window.addEventListener('rayflow-auth-change', syncToken);
    return () => {
      window.removeEventListener('storage', syncToken);
      window.removeEventListener('rayflow-auth-change', syncToken);
    };
  }, []);

  const clusters = useListFlinkClusters({ query: { enabled: hasToken } });
  const jobs = useListFlinkJobs({ current: 1, size: 20 }, { query: { enabled: hasToken } });

  const jobRows = normalizeJobs(jobs.data);
  const currentJobs = jobRows.length ? jobRows : fallbackJobs;

  const [createOpen, setCreateOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<FlinkJob | null>(null);

  const running = currentJobs.filter((job) => job.status === 'RUNNING').length;
  const failed = currentJobs.filter((job) => job.status === 'FAILED').length;
  const totalParallelism = currentJobs.reduce((sum, job) => sum + (job.parallelism ?? 0), 0);

  const clusterList = clusters.data ?? [];

  return (
    <div className="space-y-5">
      <section className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">运行中</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{running}/{currentJobs.length}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">Running jobs</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">总并行度</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{totalParallelism || '-'}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">Allocated parallelism</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">异常作业</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{failed}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">需要确认告警和日志</div>
        </Card>
      </section>

      <Card className="p-5">
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-bold text-slate-900">作业发布</h2>
            <p className="text-sm text-slate-500 font-medium">提交 SQL/JAR 作业，选择运行集群并配置发布策略。</p>
          </div>
          <Button onClick={() => setCreateOpen(true)} variant="primary" className="rounded-lg">
            新建作业
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <OperationTile title="SQL 作业" description="从 SQL 模板或编辑器创建流式作业。" />
          <OperationTile title="JAR 作业" description="上传 Jar 包并配置入口类与运行参数。" />
          <OperationTile title="Savepoint 恢复" description="基于历史 Savepoint 创建恢复发布。" />
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">作业列表</h2>
            <p className="text-sm text-slate-500 font-medium">运行状态、Flink Job ID、并行度和 Savepoint 操作。</p>
          </div>
          <Button onClick={() => void jobs.refetch()} className="rounded-lg">
            <RefreshCw className="h-4 w-4" />
            同步状态
          </Button>
        </div>
        <JobTable data={currentJobs} onEdit={setEditingJob} />
      </Card>

      <Modal onOpenChange={setCreateOpen} open={createOpen} submitLabel="创建作业" title="新建 Flink Job">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="作业名称" placeholder="dwd-order-wide" />
          <label>
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">作业类型</span>
            <select className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10">
              <option>SQL</option>
              <option>JAR</option>
              <option>Python</option>
            </select>
          </label>
          <label>
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">运行集群</span>
            <select className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10">
              {(clusterList.length ? clusterList : [{ clusterName: '未登记集群' }]).map((cluster) => (
                <option key={cluster.clusterName}>{cluster.clusterName}</option>
              ))}
            </select>
          </label>
          <Field label="并行度" placeholder="1" type="number" />
        </div>
      </Modal>

      <Modal onOpenChange={(open) => !open && setEditingJob(null)} open={Boolean(editingJob)} submitLabel="保存变更" title={`编辑 Flink Job · ${editingJob?.jobName ?? ''}`}>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="作业名称" placeholder={editingJob?.jobName ?? 'dwd-order-wide'} />
          <Field label="Flink Job ID" placeholder={editingJob?.flinkJobId ?? '运行后生成'} />
          <Field label="并行度" placeholder={String(editingJob?.parallelism ?? 1)} type="number" />
          <label>
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">发布动作</span>
            <select className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10">
              <option>更新配置</option>
              <option>触发 Savepoint</option>
              <option>停止作业</option>
              <option>从 Savepoint 恢复</option>
            </select>
          </label>
        </div>
      </Modal>
    </div>
  );
}

function OperationTile({ description, title }: { description: string; title: string }) {
  return (
    <div className="rounded-lg border border-slate-200/60 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.01)] hover:border-primary/25 hover:shadow-[0_8px_20px_-4px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 transition-all duration-300 ease-out p-5 cursor-pointer">
      <div className="text-sm font-bold text-slate-800">{title}</div>
      <p className="mt-1.5 text-xs leading-5 font-semibold text-slate-400">{description}</p>
    </div>
  );
}

function JobTable({ data, onEdit }: { data: ExtendedFlinkJob[]; onEdit?: (row: ExtendedFlinkJob) => void }) {
  const columns = useMemo<ColumnDef<ExtendedFlinkJob>[]>(
    () => [
      { accessorKey: 'jobName', header: '作业名称' },
      { accessorKey: 'jobType', header: '类型' },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status}</Badge>,
      },
      { accessorKey: 'parallelism', header: '并行度' },
      { accessorKey: 'flinkJobId', header: 'Flink 作业 ID' },
      ...(onEdit
        ? [{
            id: 'actions',
            header: '操作',
            cell: ({ row }) => <Button onClick={() => onEdit(row.original)} className="rounded-lg">编辑</Button>,
          } satisfies ColumnDef<ExtendedFlinkJob>]
        : []),
    ],
    [onEdit],
  );
  return <DataTable columns={columns} data={data} searchPlaceholder="搜索作业" />;
}
