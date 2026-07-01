'use client';

import { useMemo, useState, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Activity, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  type FlinkCluster,
  type FlinkClusterRequest,
  useCheckFlinkCluster,
  useDeleteFlinkCluster,
  useUpdateFlinkCluster,
} from '@/lib/sdk';
import { Button, SelectField } from '@/components/ui';
import { DataTable } from '@/components/data-display/data-table';
import { getErrorMessage } from '@/lib/error-message';
import { SectionCard, SectionHeader } from '@/features/settings/components/sections';

interface ClustersProps {
  clusters: FlinkCluster[];
  createError: unknown;
  creating: boolean;
  form: FlinkCluster;
  onFormChange: React.Dispatch<React.SetStateAction<FlinkCluster>>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  refetchClusters: () => Promise<FlinkCluster[]>;
}

export function Clusters({
  clusters,
  createError,
  creating,
  form,
  onFormChange,
  onSubmit,
  refetchClusters,
}: ClustersProps) {
  const [creatingPage, setCreatingPage] = useState(false);
  const [editingCluster, setEditingCluster] = useState<FlinkCluster | null>(null);
  const [editForm, setEditForm] = useState<FlinkClusterRequest>({
    clusterName: '',
    clusterType: 'standalone',
    address: 'http://host.docker.internal:8081',
    gatewayAddress: '',
    description: '',
    status: 'RUNNING',
  });

  const updateCluster = useUpdateFlinkCluster();
  const deleteCluster = useDeleteFlinkCluster();
  const checkCluster = useCheckFlinkCluster();
  const [checking, setChecking] = useState(false);

  function openEditCluster(cluster: FlinkCluster) {
    setEditForm({
      clusterName: cluster.clusterName ?? '',
      clusterType: cluster.clusterType ?? 'standalone',
      address: cluster.address ?? '',
      gatewayAddress: cluster.gatewayAddress ?? '',
      description: cluster.description ?? '',
      status: cluster.status ?? 'RUNNING',
    });
    setEditingCluster(cluster);
  }

  async function handleUpdateCluster(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingCluster?.id) return;

    try {
      await updateCluster.mutateAsync({
        id: editingCluster.id,
        data: editForm,
      });
      setEditingCluster(null);
      await refetchClusters();
      toast.success('集群配置已更新');
    } catch (error) {
      toast.error(getErrorMessage(error, '更新集群失败'));
    }
  }

  async function handleDelete(cluster: FlinkCluster) {
    if (!cluster.id) return;
    if (!window.confirm(`确认删除 Flink 集群「${cluster.clusterName ?? cluster.id}」？`)) return;

    try {
      await deleteCluster.mutateAsync({ id: cluster.id });
      await refetchClusters();
      toast.success('集群已删除');
    } catch (error) {
      toast.error(getErrorMessage(error, '删除集群失败'));
    }
  }

  async function handleCheck(cluster: FlinkCluster) {
    if (!cluster.id) return;

    setChecking(true);
    try {
      const result = await checkCluster.mutateAsync({ id: cluster.id });
      await refetchClusters();
      if (result.clusterReachable) {
        if (result.gatewayStatus === 'RUNNING') {
          toast.success(`集群「${cluster.clusterName}」和 SQL Gateway 连接正常`);
        } else if (result.gatewayStatus === 'UNREACHABLE') {
          toast.warning(`集群「${cluster.clusterName}」连接正常，但 SQL Gateway 不可用`);
        } else {
          toast.success(`集群「${cluster.clusterName}」连接正常，未配置 SQL Gateway`);
        }
      } else {
        const gatewaySuffix =
          result.gatewayStatus === 'UNREACHABLE'
            ? '，SQL Gateway 也不可用'
            : result.gatewayStatus === 'RUNNING'
              ? '，但 SQL Gateway 可用'
              : '';
        toast.error(`集群「${cluster.clusterName}」连接失败，请检查服务地址${gatewaySuffix}`);
      }
    } catch {
      toast.error('检查连通性失败');
    } finally {
      setChecking(false);
    }
  }

  if (editingCluster) {
    return (
      <div className="w-full space-y-6">
        <SectionHeader
          action={<Button onClick={() => setEditingCluster(null)}>返回列表</Button>}
          description="调整集群入口、类型和网关地址。版本会在测试连通性后自动识别。"
          title={`编辑集群 · ${editingCluster.clusterName ?? ''}`}
        />
        <SectionCard title="集群信息">
          <form className="grid gap-3 p-5 lg:grid-cols-6" onSubmit={handleUpdateCluster}>
            <label className="lg:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">集群名称</span>
              <input
                required
                value={editForm.clusterName ?? ''}
                onChange={(event) => setEditForm({ ...editForm, clusterName: event.target.value })}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
              />
            </label>
            <SelectField
              label="类型"
              value={editForm.clusterType ?? 'standalone'}
              onValueChange={(value) => setEditForm({ ...editForm, clusterType: value })}
              options={[
                { label: 'standalone', value: 'standalone' },
                { label: 'yarn', value: 'yarn' },
                { label: 'k8s', value: 'k8s' },
              ]}
            />
            <label className="lg:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">Flink 服务地址</span>
              <input
                required
                value={editForm.address ?? ''}
                onChange={(event) => setEditForm({ ...editForm, address: event.target.value })}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
              />
            </label>
            <label className="lg:col-span-3">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">SQL Gateway 地址 (可选)</span>
              <input
                value={editForm.gatewayAddress ?? ''}
                onChange={(event) => setEditForm({ ...editForm, gatewayAddress: event.target.value })}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
                placeholder="http://localhost:8083"
              />
            </label>
            <label className="lg:col-span-6">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">备注</span>
              <input
                value={editForm.description ?? ''}
                onChange={(event) => setEditForm({ ...editForm, description: event.target.value })}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
              />
            </label>
            <div className="flex justify-end gap-2 lg:col-span-6">
              <Button onClick={() => setEditingCluster(null)} type="button">
                取消
              </Button>
              <Button disabled={updateCluster.isPending} type="submit" variant="primary">
                {updateCluster.isPending ? '保存中' : '保存变更'}
              </Button>
            </div>
          </form>
        </SectionCard>
      </div>
    );
  }

  if (creatingPage) {
    return (
      <div className="w-full space-y-6">
        <SectionHeader
          action={<Button onClick={() => setCreatingPage(false)}>返回列表</Button>}
          description="管理运行集群入口与类型。版本会在测试连通性后自动识别。"
          title="添加集群"
        />
        <SectionCard title="集群信息">
          <form
            className="grid gap-3 p-5 lg:grid-cols-6"
            onSubmit={async (event) => {
              try {
                await onSubmit(event);
                setCreatingPage(false);
                toast.success('集群已添加');
              } catch (error) {
                toast.error(getErrorMessage(error, '添加集群失败'));
              }
            }}
          >
            <label className="lg:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">集群名称</span>
              <input
                required
                value={form.clusterName ?? ''}
                onChange={(event) => onFormChange((value) => ({ ...value, clusterName: event.target.value }))}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
                placeholder="Local Standalone"
              />
            </label>
            <SelectField
              label="类型"
              value={form.clusterType ?? 'standalone'}
              onValueChange={(value) => onFormChange((current) => ({ ...current, clusterType: value }))}
              options={[
                { label: 'standalone', value: 'standalone' },
                { label: 'yarn', value: 'yarn' },
                { label: 'k8s', value: 'k8s' },
              ]}
            />
            <label className="lg:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">Flink 服务地址</span>
              <input
                required
                value={form.address ?? ''}
                onChange={(event) => onFormChange((value) => ({ ...value, address: event.target.value }))}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
              />
            </label>
            <label className="lg:col-span-3">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">SQL Gateway 地址 (可选)</span>
              <input
                value={form.gatewayAddress ?? ''}
                onChange={(event) => onFormChange((value) => ({ ...value, gatewayAddress: event.target.value }))}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
                placeholder="http://localhost:8083"
              />
            </label>
            <label className="lg:col-span-6">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">备注</span>
              <input
                value={form.description ?? ''}
                onChange={(event) => onFormChange((value) => ({ ...value, description: event.target.value }))}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"
                placeholder="开发、测试或生产环境"
              />
            </label>
            {createError ? (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 lg:col-span-6">
                {createError instanceof Error ? createError.message : '添加失败'}
              </div>
            ) : null}
            <div className="flex justify-end gap-2 lg:col-span-6">
              <Button onClick={() => setCreatingPage(false)} type="button">
                取消
              </Button>
              <Button disabled={creating} type="submit" variant="primary">
                {creating ? '添加中' : '保存集群'}
              </Button>
            </div>
          </form>
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="w-full space-y-6">
      <SectionHeader
        action={
          <Button onClick={() => setCreatingPage(true)} variant="primary">
            添加集群
          </Button>
        }
        description="维护租户自管集群与入口地址。平台共享集群在此只读展示，统一由平台管理维护。"
        title="集群配置"
      />
      <SectionCard title="集群列表">
        <div className="p-5">
          <ClusterTable
            data={clusters}
            onEdit={openEditCluster}
            onDelete={handleDelete}
            onCheck={handleCheck}
            checking={checking}
          />
        </div>
      </SectionCard>
    </div>
  );
}

interface ClusterTableProps {
  data: FlinkCluster[];
  onEdit?: (row: FlinkCluster) => void;
  onDelete?: (row: FlinkCluster) => void;
  onCheck?: (row: FlinkCluster) => void;
  checking?: boolean;
}

function ClusterTable({ data, onEdit, onDelete, onCheck, checking }: ClusterTableProps) {
  const columns = useMemo<ColumnDef<FlinkCluster>[]>(
    () => [
      {
        accessorKey: 'clusterName',
        header: '集群名称',
        size: 220,
        minSize: 180,
        cell: ({ row }) => {
          const isPlatformCluster = row.original.clusterScope === 'PLATFORM';
          return (
            <div className="flex items-center gap-2">
              {isPlatformCluster ? (
                <span className="inline-flex shrink-0 items-center rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                  平台
                </span>
              ) : null}
              <span className="truncate font-semibold text-slate-900">{row.original.clusterName || '-'}</span>
            </div>
          );
        },
      },
      { accessorKey: 'clusterType', header: '部署类型' },
      {
        accessorKey: 'address',
        header: 'Flink 服务地址',
        cell: ({ row }) => (
          <code
            className="block max-w-[320px] truncate rounded border border-slate-200/40 bg-slate-50 px-1.5 py-0.5 font-mono text-xs text-slate-600"
            title={row.original.address}
          >
            {row.original.address}
          </code>
        ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => {
          const status = row.original.status;
          const label =
            status === 'RUNNING'
              ? '正常'
              : status === 'UNREACHABLE'
                ? '不可达'
                : status === 'STOPPED'
                  ? '已停止'
                  : status ?? '未知';
          const dotClass =
            status === 'RUNNING'
              ? 'bg-emerald-500'
              : status === 'UNREACHABLE'
                ? 'bg-rose-500'
                : status === 'STOPPED'
                  ? 'bg-amber-500'
                  : 'bg-slate-300';
          return (
            <span className="inline-flex items-center" title={label}>
              <span className={`h-2.5 w-2.5 rounded-full ${dotClass}`} />
            </span>
          );
        },
      },
      {
        accessorKey: 'gatewayStatus',
        header: 'SQL Gateway',
        cell: ({ row }) => {
          const status = row.original.gatewayStatus;
          const label = status === 'RUNNING' ? '正常' : status === 'UNREACHABLE' ? '不可达' : '未配置';
          const dotClass =
            status === 'RUNNING'
              ? 'bg-emerald-500'
              : status === 'UNREACHABLE'
                ? 'bg-rose-500'
                : 'bg-slate-300';
          return (
            <span className="inline-flex items-center" title={label}>
              <span className={`h-2.5 w-2.5 rounded-full ${dotClass}`} />
            </span>
          );
        },
      },
      { accessorKey: 'flinkVersion', header: 'Flink 版本' },
      {
        id: 'actions',
        header: '操作',
        cell: ({ row }) => {
          const isPlatformCluster = row.original.clusterScope === 'PLATFORM';
          return (
          <div className="flex items-center gap-1.5">
            {onCheck ? (
              <Button
                onClick={() => onCheck(row.original)}
                disabled={checking}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 p-0 hover:bg-slate-100"
                title="测试连通性"
              >
                <Activity className="h-4 w-4 text-slate-500" />
              </Button>
            ) : null}
            {onEdit && !isPlatformCluster ? (
              <Button
                onClick={() => onEdit(row.original)}
                className="flex h-8 w-8 items-center justify-center rounded-lg p-0"
                title="编辑配置"
              >
                <Pencil className="h-4 w-4" />
              </Button>
            ) : null}
            {onDelete && !isPlatformCluster ? (
              <Button
                onClick={() => onDelete(row.original)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border-rose-100 p-0 text-rose-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                title="删除集群"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            ) : null}
          </div>
        );
        },
      },
    ],
    [checking, onCheck, onDelete, onEdit],
  );

  return <DataTable columns={columns} data={data} searchPlaceholder="搜索集群" />;
}
