'use client';

import { useWorkspaceFlinkRuntimes } from '@/shared/api/use-workspace-flink-runtimes';
import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Activity, LoaderCircle, RotateCcw } from 'lucide-react';
import { toast } from '@/lib/toast';
import { DataTable } from '@/components/data-display/data-table';
import { Button, Badge, ConfirmModal, SectionCard, SectionHeader } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import {
  type FlinkDependencyTask,
  type FlinkDependencyTaskRequest,
  type FlinkRuntimeResponse,
  useCheckFlinkRuntime,
  getFlinkDependencyTask,
  startFlinkDependencyTask,
} from '@/shared/api';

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
  const clusters = useWorkspaceFlinkRuntimes();
  const checkCluster = useCheckFlinkRuntime();
  const [restartTarget, setRestartTarget] = useState<FlinkRuntimeResponse | null>(null);
  const [submittedTask, setSubmittedTask] = useState<FlinkDependencyTask | null>(null);
  const [hiddenTaskId, setHiddenTaskId] = useState<string | null>(null);
  const taskQuery = useQuery({
    queryKey: ['builtin-runtime-restart', submittedTask?.id],
    queryFn: ({ signal }) => getFlinkDependencyTask(submittedTask!.id, { signal }),
    enabled: Boolean(submittedTask),
    refetchInterval: (query) => ['SUCCEEDED', 'FAILED', 'INTERRUPTED'].includes(query.state.data?.status ?? '') ? false : 2000,
    retry: 1,
  });
  const task = taskQuery.data ?? submittedTask;
  const restarting = Boolean(task && !['SUCCEEDED', 'FAILED', 'INTERRUPTED'].includes(task.status ?? ''));
  const restartRuntime = useMutation({
    mutationFn: (request: FlinkDependencyTaskRequest) => startFlinkDependencyTask(request),
    onSuccess: (createdTask) => {
      setSubmittedTask(createdTask);
      setHiddenTaskId(null);
      setRestartTarget(null);
      toast.info('重启任务已提交，请等待目标检查、重启与就绪确认');
    },
    onError: (error) => toast.error(getErrorMessage(error, '请求内置 Flink 重启失败')),
  });

  const data = useMemo(
    () => (clusters.data ?? []).filter((item) => item.clusterScope === 'PLATFORM'),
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
              disabled={restartRuntime.isPending || restarting}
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
    [checkCluster.isPending, handleCheck, restartRuntime.isPending, restarting],
  );

  return (
    <div className="w-full space-y-6">
      <SectionHeader
        title="内置运行时"
        description="平台共享运行时在此统一查看和巡检，工作空间侧只读引用，不在这里做日常编辑。"
      />
      {task && task.id !== hiddenTaskId ? <div role="status" className={`space-y-3 rounded-lg border p-4 text-sm ${restarting ? 'border-blue-200 bg-blue-50/70' : 'border-border bg-slate-50'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">内置 Flink 重启</p>
          <Badge tone={restarting ? 'info' : task.status === 'SUCCEEDED' ? 'success' : task.status === 'FAILED' || task.status === 'INTERRUPTED' ? 'danger' : 'neutral'}>
            {restarting ? <LoaderCircle className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            {({ QUEUED: '排队中', RUNNING: '处理中', SUCCEEDED: '运行时已就绪', FAILED: '失败', INTERRUPTED: '中断' } as Record<string, string>)[task.status ?? ''] ?? '状态未知'}
          </Badge>
        </div>
        <p className={restarting ? 'text-blue-900' : 'text-muted-foreground'}>{task.items?.[0]?.message || '任务已提交，尚未确认运行时恢复。'}</p>
        {restarting ? <progress aria-label="内置 Flink 重启进度" className="h-1.5 w-full accent-blue-600" /> : null}
        {taskQuery.isError ? <p role="alert" className="text-red-700">暂时无法查询任务状态，不能确认重启结果。<Button size="sm" onClick={() => void taskQuery.refetch()}>重新查询</Button></p> : null}
        {!restarting ? <div className="flex gap-2"><Button size="sm" onClick={() => { void clusters.refetch(); }}>刷新运行时列表</Button><Button size="sm" variant="ghost" onClick={() => { if (task.id) setHiddenTaskId(task.id); }}>关闭</Button></div> : null}
      </div> : null}
      {task && task.id === hiddenTaskId ? <Button size="sm" variant="ghost" onClick={() => setHiddenTaskId(null)}>查看最近重启结果</Button> : null}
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
          if (!restartTarget?.flinkVersion || restarting || restartRuntime.isPending) return;
          restartRuntime.mutate({ profileId: `flink-${restartTarget.flinkVersion}`, action: 'RESTART_RUNTIME' });
        }}
        description={`将重启内置运行时「${restartTarget?.clusterName ?? ''}」。使用此共享运行时的所有工作空间作业可能中断，请先安排停机与保存点。系统先检查目标和 S3 加载能力，不支持的旧容器会拒绝重启并提示升级；执行后检查 Flink、SQL Gateway 和安装清单。运行时就绪不代表作业已恢复，不会自动重建旧容器。`}
      />
    </div>
  );
}
