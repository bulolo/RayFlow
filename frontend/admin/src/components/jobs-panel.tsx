'use client';

import { useMemo, useState, useEffect } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ChevronRight,
  RefreshCw,
  Play,
  Square,
  Trash2,
  Camera,
  Pencil,
  Plus,
} from 'lucide-react';
import {
  type FlinkCluster,
  type FlinkJob,
  type FlinkJobRequest,
  useListFlinkClusters,
  useListFlinkJobs,
  useSubmitFlinkJob,
  useUpdateFlinkJob,
  useDeleteFlinkJob,
  useCancelFlinkJob,
  useTriggerFlinkSavepoint,
} from '@/lib/sdk';
import { getToken } from '@/lib/auth';
import { Badge, Button, Card, Field, Modal } from '@/components/ui';
import { DataTable } from '@/components/data-table';
import { fallbackJobs, statusTone } from '@/lib/mock';
import type { ExtendedFlinkJob } from '@/types/extended';
import { toast } from 'sonner';
import { SectionHeader } from '@/components/section-header';

function normalizeJobs(data: { records?: ExtendedFlinkJob[] } | ExtendedFlinkJob[] | undefined) {
  if (Array.isArray(data)) return data;
  return (data?.records ?? []) as ExtendedFlinkJob[];
}

const emptyForm = (firstClusterId?: number): FlinkJobRequest => ({
  projectId: 1,
  jobName: '',
  jobType: 'SQL',
  executionMode: 'standalone',
  clusterId: firstClusterId,
  content: '',
  args: '',
  flinkConfig: '',
  parallelism: 1,
  description: '',
});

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

  // API hooks
  const clusters = useListFlinkClusters({ query: { enabled: hasToken } });
  const jobs = useListFlinkJobs({ current: 1, size: 20 }, { query: { enabled: hasToken } });
  
  const submitJob = useSubmitFlinkJob();
  const updateJob = useUpdateFlinkJob();
  const deleteJob = useDeleteFlinkJob();
  const cancelJob = useCancelFlinkJob();
  const triggerSavepoint = useTriggerFlinkSavepoint();

  const clusterList = clusters.data ?? [];
  const firstClusterId = clusterList.length > 0 ? clusterList[0].id : undefined;

  const jobRows = normalizeJobs(jobs.data);
  const currentJobs = jobRows.length ? jobRows : fallbackJobs;

  // Form states
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<FlinkJobRequest>(emptyForm());

  useEffect(() => {
    if (createOpen && firstClusterId) {
      setCreateForm(emptyForm(Number(firstClusterId)));
    }
  }, [createOpen, firstClusterId]);

  const [editingJob, setEditingJob] = useState<FlinkJob | null>(null);
  const [editForm, setEditForm] = useState<FlinkJobRequest>(emptyForm());

  useEffect(() => {
    if (editingJob) {
      setEditForm({
        projectId: editingJob.projectId ?? 1,
        jobName: editingJob.jobName ?? '',
        jobType: editingJob.jobType ?? 'JAR',
        executionMode: editingJob.executionMode ?? 'standalone',
        clusterId: editingJob.clusterId ?? undefined,
        content: editingJob.content ?? '',
        args: editingJob.args ?? '',
        flinkConfig: editingJob.flinkConfig ?? '',
        parallelism: editingJob.parallelism ?? 1,
        description: editingJob.description ?? '',
      });
    }
  }, [editingJob]);

  // Savepoint trigger modal states
  const [savepointJob, setSavepointJob] = useState<FlinkJob | null>(null);
  const [savepointTarget, setSavepointTarget] = useState('');
  const [savepointCancel, setSavepointCancel] = useState(false);

  const runningCount = currentJobs.filter((job) => job.status === 'RUNNING').length;
  const failedCount = currentJobs.filter((job) => job.status === 'FAILED').length;
  const totalParallelism = currentJobs.reduce((sum, job) => sum + (job.parallelism ?? 0), 0);

  const saving = submitJob.isPending || updateJob.isPending;

  // Handlers
  async function handleCreate() {
    if (!createForm.jobName) {
      toast.error('作业名称不能为空');
      return;
    }
    if (!createForm.clusterId) {
      toast.error('请选择运行集群');
      return;
    }
    try {
      await submitJob.mutateAsync({ data: createForm });
      jobs.refetch();
      setCreateOpen(false);
      setCreateForm(emptyForm(firstClusterId ? Number(firstClusterId) : undefined));
      toast.success(`作业「${createForm.jobName}」提交创建成功`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || '提交作业失败');
    }
  }

  async function handleUpdate() {
    if (!editingJob?.id) return;
    if (!editForm.jobName) {
      toast.error('作业名称不能为空');
      return;
    }
    try {
      await updateJob.mutateAsync({ id: editingJob.id, data: editForm });
      jobs.refetch();
      setEditingJob(null);
      toast.success(`作业「${editForm.jobName}」配置更新成功`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || '修改作业失败');
    }
  }

  async function handleDelete(job: FlinkJob) {
    if (!job.id) return;
    if (!window.confirm(`确认删除 Flink 作业「${job.jobName ?? job.id}」？`)) return;
    try {
      await deleteJob.mutateAsync({ id: job.id });
      jobs.refetch();
      toast.success(`作业「${job.jobName}」已删除`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || '删除作业失败');
    }
  }

  async function handleCancel(job: FlinkJob) {
    if (!job.id) return;
    if (!window.confirm(`确认停止并取消运行 Flink 作业「${job.jobName}」？`)) return;
    try {
      await cancelJob.mutateAsync({ id: job.id });
      jobs.refetch();
      toast.success(`作业「${job.jobName}」已发送停止指令`);
    } catch (err: any) {
      toast.error(err.response?.data?.message || '停止作业失败，请确认 Flink Job ID 已配置且集群在线');
    }
  }

  async function handleTriggerSavepoint() {
    if (!savepointJob?.id) return;
    try {
      await triggerSavepoint.mutateAsync({
        id: savepointJob.id,
        data: {
          targetDirectory: savepointTarget.trim() || undefined,
          cancelJob: savepointCancel,
        },
      });
      setSavepointJob(null);
      setSavepointTarget('');
      setSavepointCancel(false);
      jobs.refetch();
      toast.success('Savepoint 触发成功');
    } catch (err: any) {
      toast.error(err.response?.data?.message || '触发 Savepoint 失败');
    }
  }

  return (
    <div className="space-y-5">
      {/* 状态卡片 */}
      <section className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">运行中</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{runningCount}/{currentJobs.length}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">Running jobs</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">总并行度</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{totalParallelism || '-'}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">Allocated parallelism</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">异常作业</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{failedCount}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">需要确认告警和日志</div>
        </Card>
      </section>

      {/* 作业发布 */}
      <Card className="p-5">
        <SectionHeader
          title="作业发布"
          description="提交 SQL/JAR 作业，选择运行集群并配置发布参数。"
          actions={
            <Button onClick={() => setCreateOpen(true)} variant="primary" className="rounded-lg flex items-center gap-1">
            <Plus className="h-4 w-4" />
            创建作业
            </Button>
          }
        />
        <div className="grid gap-3 md:grid-cols-3">
          <OperationTile title="SQL 作业" description="从 SQL 模板或编辑器编写 DDL/DML 创建流式作业。" />
          <OperationTile title="JAR 作业" description="指定 Jar 包文件路径并配置入口类与运行参数。" />
          <OperationTile title="Savepoint 恢复" description="基于历史状态快照目录创建恢复发布。" />
        </div>
      </Card>

      {/* 作业列表 */}
      <Card className="p-5">
        <SectionHeader
          title="作业列表"
          description="运行状态、Flink Job ID、并行度和 Savepoint 联动操作。"
          actions={
            <Button onClick={() => void jobs.refetch()} className="rounded-lg flex items-center gap-1.5">
            <RefreshCw className="h-4 w-4" />
            同步状态
            </Button>
          }
        />
        <JobTable
          data={currentJobs}
          onEdit={setEditingJob}
          onCancel={handleCancel}
          onDelete={handleDelete}
          onSavepoint={setSavepointJob}
        />
      </Card>

      {/* 创建作业 Modal */}
      <Modal
        onOpenChange={setCreateOpen}
        open={createOpen}
        submitLabel="创建作业"
        title="创建 Flink Job"
        onSubmit={handleCreate}
        disabled={saving}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <Field
            label="作业名称"
            placeholder="dwd-order-wide"
            value={createForm.jobName}
            onChange={(e) => setCreateForm({ ...createForm, jobName: e.target.value })}
          />
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">作业类型</span>
            <select
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
              value={createForm.jobType}
              onChange={(e) => setCreateForm({ ...createForm, jobType: e.target.value as any, content: '' })}
            >
              <option value="SQL">SQL</option>
              <option value="JAR">JAR</option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">运行集群</span>
            <select
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
              value={String(createForm.clusterId ?? '')}
              onChange={(e) => setCreateForm({ ...createForm, clusterId: Number(e.target.value) || undefined })}
            >
              <option value="">选择运行集群</option>
              {clusterList.map((cluster) => (
                <option key={cluster.id} value={cluster.id}>{cluster.clusterName}</option>
              ))}
            </select>
          </label>
          <Field
            label="并行度"
            placeholder="1"
            type="number"
            value={String(createForm.parallelism ?? '')}
            onChange={(e) => setCreateForm({ ...createForm, parallelism: Number(e.target.value) || 1 })}
          />

          {createForm.jobType === 'SQL' ? (
            <div className="md:col-span-2">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-500">SQL 内容 (Flink SQL DDL/DML)</span>
                <textarea
                  className="h-32 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
                  placeholder="-- 编写 Flink SQL 脚本&#10;CREATE TABLE source_table ( ... ) WITH ( ... );"
                  value={createForm.content}
                  onChange={(e) => setCreateForm({ ...createForm, content: e.target.value })}
                />
              </label>
            </div>
          ) : (
            <div className="md:col-span-2">
              <Field
                label="JAR 路径 (JAR File Location)"
                placeholder="e.g. hdfs:///flink/jars/my-job.jar"
                value={createForm.content}
                onChange={(e) => setCreateForm({ ...createForm, content: e.target.value })}
              />
            </div>
          )}

          <div className="md:col-span-2">
            <Field
              label="启动参数 (Arguments)"
              placeholder="e.g. --bootstrap.servers localhost:9092"
              value={createForm.args || ''}
              onChange={(e) => setCreateForm({ ...createForm, args: e.target.value })}
            />
          </div>
          <div className="md:col-span-2">
            <Field
              label="Flink 配置 (Flink Custom Config JSON)"
              placeholder='e.g. {"state.backend": "rocksdb"}'
              value={createForm.flinkConfig || ''}
              onChange={(e) => setCreateForm({ ...createForm, flinkConfig: e.target.value })}
            />
          </div>
          <div className="md:col-span-2">
            <Field
              label="描述"
              placeholder="简要描述作业的业务职责"
              value={createForm.description || ''}
              onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
            />
          </div>
        </div>
      </Modal>

      {/* 编辑配置 Modal */}
      <Modal
        onOpenChange={(open) => !open && setEditingJob(null)}
        open={Boolean(editingJob)}
        submitLabel="保存配置"
        title={`编辑 Flink Job · ${editingJob?.jobName ?? ''}`}
        onSubmit={handleUpdate}
        disabled={saving}
      >
        <div className="grid gap-3 md:grid-cols-2">
          <Field
            label="作业名称"
            value={editForm.jobName}
            onChange={(e) => setEditForm({ ...editForm, jobName: e.target.value })}
          />
          <Field
            label="并行度"
            type="number"
            value={String(editForm.parallelism ?? '')}
            onChange={(e) => setEditForm({ ...editForm, parallelism: Number(e.target.value) || 1 })}
          />
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">运行集群</span>
            <select
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
              value={String(editForm.clusterId ?? '')}
              onChange={(e) => setEditForm({ ...editForm, clusterId: Number(e.target.value) || undefined })}
            >
              <option value="">选择运行集群</option>
              {clusterList.map((cluster) => (
                <option key={cluster.id} value={cluster.id}>{cluster.clusterName}</option>
              ))}
            </select>
          </label>

          {editingJob?.jobType === 'SQL' ? (
            <div className="md:col-span-2">
              <label className="block">
                <span className="mb-1.5 block text-xs font-semibold text-slate-500">SQL 内容 (Flink SQL DDL/DML)</span>
                <textarea
                  className="h-32 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
                  value={editForm.content}
                  onChange={(e) => setEditForm({ ...editForm, content: e.target.value })}
                />
              </label>
            </div>
          ) : (
            <div className="md:col-span-2">
              <Field
                label="JAR 路径 (JAR File Location)"
                value={editForm.content}
                onChange={(e) => setEditForm({ ...editForm, content: e.target.value })}
              />
            </div>
          )}

          <div className="md:col-span-2">
            <Field
              label="启动参数 (Arguments)"
              value={editForm.args || ''}
              onChange={(e) => setEditForm({ ...editForm, args: e.target.value })}
            />
          </div>
          <div className="md:col-span-2">
            <Field
              label="Flink 配置 (Flink Custom Config JSON)"
              value={editForm.flinkConfig || ''}
              onChange={(e) => setEditForm({ ...editForm, flinkConfig: e.target.value })}
            />
          </div>
          <div className="md:col-span-2">
            <Field
              label="描述"
              value={editForm.description || ''}
              onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
            />
          </div>
        </div>
      </Modal>

      {/* 触发 Savepoint Modal */}
      <Modal
        onOpenChange={(open) => !open && setSavepointJob(null)}
        open={Boolean(savepointJob)}
        submitLabel="触发 Savepoint"
        title={`触发 Savepoint · ${savepointJob?.jobName ?? ''}`}
        onSubmit={handleTriggerSavepoint}
        disabled={triggerSavepoint.isPending}
      >
        <div className="space-y-4">
          <Field
            label="Savepoint 保存路径 (目标目录)"
            placeholder="e.g. hdfs:///flink/savepoints/"
            value={savepointTarget}
            onChange={(e) => setSavepointTarget(e.target.value)}
          />
          <label className="flex items-center gap-2 cursor-pointer mt-2 select-none">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/20"
              checked={savepointCancel}
              onChange={(e) => setSavepointCancel(e.target.checked)}
            />
            <span className="text-xs font-semibold text-slate-600">同时停止作业 (Cancel Job)</span>
          </label>
        </div>
      </Modal>
    </div>
  );
}

function OperationTile({ description, title }: { description: string; title: string }) {
  return (
    <div className="card-hover cursor-pointer rounded-lg border border-border-subtle bg-white p-5">
      <div className="text-sm font-bold text-slate-800">{title}</div>
      <p className="mt-1.5 text-xs leading-5 font-semibold text-slate-400">{description}</p>
    </div>
  );
}

// --- Component 2: Job Table ---
interface JobTableProps {
  data: ExtendedFlinkJob[];
  onEdit?: (row: ExtendedFlinkJob) => void;
  onCancel?: (row: ExtendedFlinkJob) => void;
  onDelete?: (row: ExtendedFlinkJob) => void;
  onSavepoint?: (row: ExtendedFlinkJob) => void;
}

function JobTable({ data, onEdit, onCancel, onDelete, onSavepoint }: JobTableProps) {
  const columns = useMemo<ColumnDef<ExtendedFlinkJob>[]>(
    () => [
      { accessorKey: 'jobName', header: '作业名称' },
      {
        accessorKey: 'jobType',
        header: '类型',
        cell: ({ row }) => <Badge tone="info">{row.original.jobType}</Badge>,
      },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status}</Badge>,
      },
      { accessorKey: 'parallelism', header: '并行度' },
      {
        accessorKey: 'flinkJobId',
        header: 'Flink 作业 ID',
        cell: ({ row }) => (
          <code className="text-xs bg-slate-50 px-1 py-0.5 rounded border border-slate-200/40 font-mono text-slate-600">
            {row.original.flinkJobId || '-'}
          </code>
        ),
      },
      {
        id: 'actions',
        header: '操作',
        cell: ({ row }) => {
          const isRunning = row.original.status === 'RUNNING';
          return (
            <div className="flex items-center gap-2">
              {isRunning && onSavepoint && (
                <Button
                  onClick={() => onSavepoint(row.original)}
                  className="h-8 rounded-lg flex items-center gap-1"
                >
                  <Camera className="h-3.5 w-3.5 text-slate-500" />
                  Savepoint
                </Button>
              )}
              {isRunning && onCancel && (
                <Button
                  onClick={() => onCancel(row.original)}
                  className="h-8 rounded-lg text-amber-600 hover:text-amber-700 hover:bg-amber-50 border-amber-100 hover:border-amber-200 flex items-center gap-1"
                >
                  <Square className="h-3.5 w-3.5" />
                  停止
                </Button>
              )}
              {onEdit && (
                <Button
                  onClick={() => onEdit(row.original)}
                  className="h-8 rounded-lg flex items-center gap-1"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  编辑
                </Button>
              )}
              {!isRunning && onDelete && (
                <Button
                  onClick={() => onDelete(row.original)}
                  className="h-8 rounded-lg text-rose-600 hover:text-rose-700 hover:bg-rose-50 border-rose-100 hover:border-rose-200 flex items-center gap-1"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  删除
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [onEdit, onCancel, onDelete, onSavepoint],
  );

  return <DataTable columns={columns} data={data} searchPlaceholder="搜索作业..." />;
}
