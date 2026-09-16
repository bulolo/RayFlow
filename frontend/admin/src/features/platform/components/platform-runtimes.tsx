'use client';

import { useCallback, useMemo, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Activity, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable } from '@/components/data-display/data-table';
import { Button, Badge, ConfirmModal, SectionCard, SectionHeader } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import {
  type FlinkRuntimeResponse,
  useCheckFlinkRuntime,
  useListFlinkRuntimes,
} from '@/shared/api';
import { startFlinkDependencyTask } from '@/shared/api/flink-dependencies';

function statusTone(status?: string): 'success' | 'danger' | 'warning' | 'neutral' {
  if (status === 'RUNNING') return 'success';
  if (status === 'UNREACHABLE') return 'danger';
  if (status === 'STOPPED') return 'warning';
  return 'neutral';
}

function statusLabel(status?: string) {
  if (status === 'RUNNING') return '正常';
  if (status === 'UNREACHABLE') return '不可达';
  if (status === 'STOPPED') return '已停止';
  return '未知';
}

export function PlatformRuntimes() {
  const clusters = useListFlinkRuntimes();
  const checkCluster = useCheckFlinkRuntime();
  const [restartTarget, setRestartTarget] = useState<FlinkRuntimeResponse | null>(null);
  const restartRuntime = useMutation({
    mutationFn: startFlinkDependencyTask,
    onSuccess: async () => {
      setRestartTarget(null);
      toast.success('内置 Flink 重启操作已完成，正在等待运行时恢复');
      await clusters.refetch();
    },
    onError: (error) => toast.error(getErrorMessage(error, '请求内置 Flink 重启失败')),
  });

  const data = useMemo(
    () => (clusters.data?.list ?? []).filter((item) => item.clusterScope === 'PLATFORM'),
    [clusters.data],
  );

  const handleCheck = useCallback(async (cluster: FlinkRuntimeResponse) => {
    if (!cluster.id) return;
    try {
      const result = await checkCluster.mutateAsync({ id: cluster.id });
      void clusters.refetch();
      if (result.clusterReachable) {
        if (result.gatewayStatus === 'RUNNING') {
          toast.success(`平台 Flink 运行时「${cluster.clusterName}」和 SQL Gateway 连接正常`);
        } else if (result.gatewayStatus === 'UNREACHABLE') {
          toast.warning(`平台 Flink 运行时「${cluster.clusterName}」连接正常，但 SQL Gateway 不可用`);
        } else {
          toast.success(`平台 Flink 运行时「${cluster.clusterName}」连接正常，未配置 SQL Gateway`);
        }
      } else {
        toast.error(`平台 Flink 运行时「${cluster.clusterName}」连接失败，请检查服务地址`);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '检查平台 Flink 运行时失败'));
    }
  }, [checkCluster, clusters]);

  function isBuiltinRuntime(cluster: FlinkRuntimeResponse) {
    return cluster.jarBaseline === 'RUNTIME_MANAGED' && cluster.description === '内置运行时';
  }

  const columns = useMemo<ColumnDef<FlinkRuntimeResponse>[]>(
    () => [
      {
        accessorKey: 'clusterName',
        header: 'Flink 运行时名称',
        cell: ({ row }) => <span className="font-semibold text-foreground">{row.original.clusterName || '-'}</span>,
      },
      { accessorKey: 'clusterType', header: '部署类型' },
      {
        accessorKey: 'address',
        header: 'Flink 服务地址',
        cell: ({ row }) => (
          <code className="block max-w-[320px] truncate rounded border border-border/40 bg-zinc-50 px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
            {row.original.address}
          </code>
        ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => (
          <Badge tone={statusTone(row.original.status)} className="font-semibold">
            {statusLabel(row.original.status)}
          </Badge>
        ),
      },
      {
        accessorKey: 'gatewayStatus',
        header: 'SQL Gateway',
        cell: ({ row }) => (
          <Badge tone={statusTone(row.original.gatewayStatus)} className="font-semibold">
            {statusLabel(row.original.gatewayStatus)}
          </Badge>
        ),
      },
      { accessorKey: 'flinkVersion', header: 'Flink 版本' },
      {
        id: 'actions',
        header: '操作',
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            <Button
              onClick={() => void handleCheck(row.original)}
              disabled={checkCluster.isPending}
              variant="secondary"
              size="icon"
              className="h-8 w-8"
              title="测试连通性"
            >
              <Activity className="h-4 w-4 text-muted-foreground" />
            </Button>
            {isBuiltinRuntime(row.original) ? <Button
              onClick={() => setRestartTarget(row.original)}
              disabled={restartRuntime.isPending}
              variant="secondary"
              size="icon"
              className="h-8 w-8"
              title="重启内置 Flink"
            >
              <RotateCcw className="h-4 w-4 text-amber-700" />
            </Button> : null}
          </div>
        ),
      },
    ],
    [checkCluster.isPending, handleCheck, restartRuntime.isPending],
  );

  return (
    <div className="w-full space-y-6">
      <SectionHeader
        title="内置运行时"
        description="平台共享运行时在此统一查看和巡检，工作空间侧只读引用，不在这里做日常编辑。"
      />
      <SectionCard title="平台共享运行时">
        <div className="p-5">
          <DataTable columns={columns} data={data} searchPlaceholder="搜索平台运行时" />
        </div>
      </SectionCard>
      <ConfirmModal
        open={Boolean(restartTarget)}
        onClose={() => setRestartTarget(null)}
        title="重启内置 Flink"
        confirmLabel="确认重启"
        loading={restartRuntime.isPending}
        tone="danger"
        onConfirm={() => {
          if (!restartTarget?.flinkVersion) return;
          restartRuntime.mutate({ profileId: `flink-${restartTarget.flinkVersion}`, action: 'RESTART_RUNTIME' });
        }}
        description="平台会立即重启内置 Flink。运行中的作业将中断；新实例会在启动前校验并安装当前运行时清单。"
      />
    </div>
  );
}
