'use client';

import { useMemo, useState, useEffect } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  ChevronRight,
} from 'lucide-react';
import {
  type FlussTopic,
  useListFlussTopics,
} from '@/lib/sdk';
import { getToken } from '@/lib/auth';
import { Badge, Button, Card, Field, Modal } from '@/components/ui';
import { DataTable } from '@/components/data-table';

function statusTone(status?: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (!status) return 'neutral';
  if (['RUNNING', 'UP', 'ACTIVE'].includes(status)) return 'success';
  if (['CREATED', 'PENDING', 'STOPPED'].includes(status)) return 'warning';
  if (['FAILED', 'UNREACHABLE', 'ERROR'].includes(status)) return 'danger';
  return 'info';
}

export function FlussPanel() {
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

  const fluss = useListFlussTopics({ query: { enabled: hasToken } });
  const currentTopics = fluss.data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState<FlussTopic | null>(null);

  const buckets = currentTopics.reduce((sum, topic) => sum + (topic.bucketCount ?? 0), 0);

  return (
    <div className="space-y-5">
      <section className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">Topics</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{currentTopics.length}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">已登记主题</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">Buckets</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{buckets}</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">总 Bucket 数</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500 font-semibold">Schema 策略</div>
          <div className="mt-2 text-2xl font-bold text-slate-900">兼容</div>
          <div className="mt-1 text-xs text-slate-400 font-semibold">默认向后兼容</div>
        </Card>
      </section>

      <Card className="p-5">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Topic 管理</h2>
            <p className="text-sm text-slate-500 font-medium">创建 Topic、配置分区副本和保留策略。</p>
          </div>
          <Button onClick={() => setCreateOpen(true)} variant="primary" className="rounded-lg">
            新建 Topic
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <FlussTable data={currentTopics} onEdit={setEditingTopic} />
      </Card>

      <Modal onOpenChange={setCreateOpen} open={createOpen} submitLabel="创建 Topic" title="新建 Fluss Topic">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Topic 名称" placeholder="ods_user_events" />
          <Field label="Namespace" placeholder="default" />
          <Field label="Bucket 数" placeholder="6" type="number" />
          <Field label="副本数" placeholder="3" type="number" />
        </div>
      </Modal>

      <Modal onOpenChange={(open) => !open && setEditingTopic(null)} open={Boolean(editingTopic)} submitLabel="保存 Topic" title={`编辑 Topic · ${editingTopic?.topicName ?? ''}`}>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Topic 名称" placeholder={editingTopic?.topicName ?? 'ods_user_events'} />
          <Field label="Namespace" placeholder={editingTopic?.namespaceName ?? 'default'} />
          <Field label="Bucket 数" placeholder={String(editingTopic?.bucketCount ?? 6)} type="number" />
          <Field label="副本数" placeholder={String(editingTopic?.replicationFactor ?? 3)} type="number" />
        </div>
      </Modal>
    </div>
  );
}

function FlussTable({ data, onEdit }: { data: FlussTopic[]; onEdit?: (row: FlussTopic) => void }) {
  const columns = useMemo<ColumnDef<FlussTopic>[]>(
    () => [
      { accessorKey: 'topicName', header: '主题名称' },
      { accessorKey: 'bucketCount', header: '分区数量 (Buckets)' },
      { accessorKey: 'replicationFactor', header: '副本系数 (Replicas)' },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status ?? 'UNKNOWN'}</Badge>,
      },
      ...(onEdit
        ? [{
            id: 'actions',
            header: '操作',
            cell: ({ row }) => <Button onClick={() => onEdit(row.original)} className="rounded-lg">编辑</Button>,
          } satisfies ColumnDef<FlussTopic>]
        : []),
    ],
    [onEdit],
  );
  return <DataTable columns={columns} data={data} searchPlaceholder="搜索主题" />;
}
