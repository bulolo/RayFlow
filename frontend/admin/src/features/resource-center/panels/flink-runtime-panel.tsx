'use client';

import { useEffect, useMemo, useState } from 'react';
import { getErrorMessage } from '@/lib/error-message';
import { toast } from '@/lib/toast';
import {
  useCheckFlinkGateway,
  useCheckFlinkRuntime,
  useCreateFlinkRuntime,
  useDeleteFlinkRuntime,
  useForceCleanupFlinkSessionRuntime,
  useStartFlinkSessionGateway,
  useStartFlinkSessionRuntime,
  useStopFlinkSessionGateway,
  useStopFlinkSessionRuntime,
  useUpdateFlinkRuntime,
  type FlinkRuntimeRequest,
  type FlinkRuntimeResponse,
} from '@/shared/api';
import { hasWorkspacePermission, useWorkspacePermissions } from '@/shared/auth/workspace-permissions';
import { useWorkspaceFlinkRuntimes } from '@/shared/api/use-workspace-flink-runtimes';
import { useAuthStore } from '@/stores/auth-store';
import { FlinkRuntimeContent } from '../components/flink-runtime-content';
import { formFromFlinkRuntime, normalizeFlinkRuntimeForm } from '../lib/resource-center-forms';

function hasRuntimeConfigurationChanges(runtime: FlinkRuntimeResponse, data: FlinkRuntimeRequest) {
  const before = normalizeFlinkRuntimeForm(formFromFlinkRuntime(runtime), runtime);
  const after = normalizeFlinkRuntimeForm(data, runtime);
  const configurationKeys: (keyof FlinkRuntimeRequest)[] = [
    'clusterType', 'deploymentMode', 'namespaceName', 'serviceAccount', 'image', 'imagePullPolicy',
    'serviceExposureType', 'gatewayAutoStart', 'gatewayCpuRequest', 'gatewayCpuLimit',
    'gatewayMemoryRequestMiB', 'gatewayMemoryLimitMiB', 'gatewayHeapMiB', 'kubeConfigRef',
    'podTemplate', 'flinkConfig', 'defaultJobManagerMemory',
    'defaultJobManagerCpu', 'defaultTaskManagerMemory', 'defaultTaskManagerCpu', 'defaultTaskSlots',
    'maxTaskManagers',
  ];
  return configurationKeys.some((key) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null));
}

export function FlinkRuntimePanel() {
  const authenticated = useAuthStore((state) => state.authenticated);
  const workspacePermissions = useWorkspacePermissions();
  const canManage = ['flink-runtime:create', 'flink-runtime:update', 'flink-runtime:delete', 'flink-runtime:session', 'flink-runtime:gateway']
    .some((permission) => hasWorkspacePermission(workspacePermissions.data, permission));
  const runtimesQuery = useWorkspaceFlinkRuntimes(authenticated);
  const checkFlinkRuntime = useCheckFlinkRuntime();
  const checkFlinkGateway = useCheckFlinkGateway();
  const createFlinkRuntime = useCreateFlinkRuntime();
  const updateFlinkRuntime = useUpdateFlinkRuntime();
  const deleteFlinkRuntime = useDeleteFlinkRuntime();
  const startSession = useStartFlinkSessionRuntime();
  const stopSession = useStopFlinkSessionRuntime();
  const forceCleanupSession = useForceCleanupFlinkSessionRuntime();
  const startGateway = useStartFlinkSessionGateway();
  const stopGateway = useStopFlinkSessionGateway();
  const runtimes = useMemo(() => runtimesQuery.data ?? [], [runtimesQuery.data]);
  const [checkingRuntimeId, setCheckingRuntimeId] = useState<number | null>(null);
  const mutating =
    createFlinkRuntime.isPending ||
    updateFlinkRuntime.isPending ||
    deleteFlinkRuntime.isPending ||
    startSession.isPending ||
    stopSession.isPending ||
    startGateway.isPending ||
    stopGateway.isPending ||
    forceCleanupSession.isPending;
  const initialLoading =
    authenticated &&
    !runtimesQuery.data &&
    (runtimesQuery.isLoading || runtimesQuery.isFetching);

  async function handleCheckGateway(cluster: FlinkRuntimeResponse) {
    if (!cluster.id) return;
    setCheckingRuntimeId(cluster.id);
    try {
      const status = await checkFlinkGateway.mutateAsync({ id: cluster.id });
      await runtimesQuery.refetch();
      if (status === 'RUNNING') toast.success(`「${cluster.clusterName}」SQL Gateway 检查通过`);
      else if (status === 'NOT_CONFIGURED') toast.warning('SQL Gateway 未配置地址');
      else toast.error(`「${cluster.clusterName}」SQL Gateway 不可用，请检查地址和服务状态`);
    } catch (error) {
      toast.error(getErrorMessage(error, '检查 SQL Gateway 失败'));
    } finally {
      setCheckingRuntimeId(null);
    }
  }

  async function handleCheckRuntime(cluster: FlinkRuntimeResponse) {
    if (!cluster.id) return;
    setCheckingRuntimeId(cluster.id);
    try {
      const result = await checkFlinkRuntime.mutateAsync({ id: cluster.id });
      await runtimesQuery.refetch();
      const isK8sApp = cluster.clusterType === 'kubernetes' && cluster.deploymentMode === 'application';
      if (result.clusterReachable) {
        if (isK8sApp) {
          toast.success(
            `K8s 配置「${cluster.clusterName}」检测通过，Namespace ${cluster.namespaceName ?? '-'} 可达`,
          );
        } else {
          const gatewayMessage =
            result.gatewayStatus === 'RUNNING'
              ? '，SQL Gateway 正常'
              : result.gatewayStatus === 'UNREACHABLE'
                ? '，SQL Gateway 不可用'
                : '';
          toast.success(
            `连接「${cluster.clusterName}」检测通过，Flink ${result.flinkVersion ?? '2.x'}${gatewayMessage}`,
          );
          if (result.failureReason) toast.warning(result.failureReason);
        }
        return;
      }
      if (isK8sApp) {
        toast.error(result.failureReason || `K8s 配置「${cluster.clusterName}」不可用`);
        return;
      }
      toast.error(
        result.failureReason ||
          (result.flinkVersion
            ? `连接「${cluster.clusterName}」不可用，当前版本 ${result.flinkVersion}；RayFlow 仅支持 Flink 2.x`
            : `连接「${cluster.clusterName}」不可用，请检查 REST 地址`),
      );
    } catch (error) {
      await runtimesQuery.refetch();
      toast.error(getErrorMessage(error, '检测 Flink 运行时失败'));
    } finally {
      setCheckingRuntimeId(null);
    }
  }

  async function handleCreateRuntime(data: FlinkRuntimeRequest) {
    try {
      await createFlinkRuntime.mutateAsync({ data });
      await runtimesQuery.refetch();
      toast.success(`Flink 运行时「${data.clusterName}」已添加`);
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, '添加 Flink 运行时失败'));
      return false;
    }
  }

  async function handleUpdateRuntime(runtime: FlinkRuntimeResponse, data: FlinkRuntimeRequest) {
    if (!runtime.id) {
      toast.error(`未找到 Flink 运行时「${runtime.clusterName ?? '-'}」`);
      return false;
    }
    try {
      await updateFlinkRuntime.mutateAsync({ id: runtime.id, data });
      await runtimesQuery.refetch();
      if (
        runtime.clusterType === 'kubernetes' && runtime.deploymentMode === 'session' &&
        hasRuntimeConfigurationChanges(runtime, data)
      ) {
        if (runtime.status === 'RUNNING') {
          toast.warning(`Flink 运行时「${data.clusterName}」配置已保存并标记待重启；重启会中断正在运行的作业`);
        } else if (runtime.status === 'STOPPED') {
          toast.info(`Flink 运行时「${data.clusterName}」配置已保存，下次启动 Session 时生效`);
        } else {
          toast.warning(`Flink 运行时「${data.clusterName}」配置已保存；请确认 Session 状态，并在运行时重启后应用新配置`);
        }
      } else {
        toast.success(`Flink 运行时「${data.clusterName}」已更新`);
      }
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, '更新 Flink 运行时失败'));
      return false;
    }
  }

  async function handleDeleteRuntime(runtime: FlinkRuntimeResponse) {
    if (!runtime.id) {
      toast.error(`未找到 Flink 运行时「${runtime.clusterName ?? '-'}」`);
      return false;
    }
    try {
      await deleteFlinkRuntime.mutateAsync({ id: runtime.id });
      await runtimesQuery.refetch();
      toast.success(`Flink 运行时「${runtime.clusterName}」已删除`);
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, '删除 Flink 运行时失败'));
      return false;
    }
  }

  async function handleSession(runtime: FlinkRuntimeResponse, action: 'start' | 'stop') {
    if (!runtime.id) return false;
    try {
      const result = await (action === 'start' ? startSession : stopSession).mutateAsync({ id: runtime.id });
      await runtimesQuery.refetch();
      if (result.clusterStatus === 'UNREACHABLE')
        toast.error(result.failureReason || 'Session 状态不可用，请检查连接');
      else if (result.clusterStatus === 'RUNNING' && result.failureReason)
        toast.warning(result.failureReason);
      else toast.success(action === 'start' ? 'Session 启动请求已处理' : 'Session 停止请求已处理');
      return true;
    } catch (error) {
      await runtimesQuery.refetch();
      toast.error(getErrorMessage(error, 'Session 操作失败'));
      return false;
    }
  }

  async function handleForceCleanup(runtime: FlinkRuntimeResponse) {
    if (!runtime.id) return false;
    try {
      const result = await forceCleanupSession.mutateAsync({ id: runtime.id });
      await runtimesQuery.refetch();
      if (result.failureReason) toast.warning(result.failureReason);
      else toast.success(`「${runtime.clusterName}」Session 资源已清理，可以重新启动`);
      return true;
    } catch (error) {
      await runtimesQuery.refetch();
      toast.error(getErrorMessage(error, '强制清理 Session 资源失败'));
      return false;
    }
  }

  async function handleGateway(runtime: FlinkRuntimeResponse, action: 'start' | 'stop') {
    if (!runtime.id) return false;
    try {
      const result = await (action === 'start' ? startGateway : stopGateway).mutateAsync({ id: runtime.id });
      await runtimesQuery.refetch();
      if (result.failureReason) toast.warning(result.failureReason);
      else
        toast.success(
          action === 'start' ? 'SQL Gateway 启动请求已处理' : 'SQL Gateway 关闭请求已处理，Session 保持运行',
        );
      return true;
    } catch (error) {
      await runtimesQuery.refetch();
      toast.error(getErrorMessage(error, 'SQL Gateway 操作失败'));
      return false;
    }
  }

  const { mutateAsync: checkSessionStatus } = checkFlinkRuntime;
  const { refetch: refetchRuntimes } = runtimesQuery;
  // Poll transitional states and transient probe failures.
  useEffect(() => {
    const pending = runtimes.filter(
      (runtime) =>
        runtime.clusterType === 'kubernetes' &&
        runtime.deploymentMode === 'session' &&
        (['STARTING', 'STOPPING', 'UNREACHABLE'].includes(runtime.status ?? '') ||
          (runtime.status === 'RUNNING' &&
            ['STARTING', 'STOPPING', 'UNREACHABLE'].includes(runtime.gatewayStatus ?? ''))),
    );
    if (!canManage || pending.length === 0) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        for (const runtime of pending) {
          if (cancelled) return;
          if (runtime.id) {
            try {
              await checkSessionStatus({ id: runtime.id });
            } catch {
              /* One unavailable runtime must not starve the others. */
            }
          }
        }
        if (!cancelled) await refetchRuntimes();
      } catch {
        /* Keep the last state and retry; manual check exposes diagnostics. */
      }
      if (!cancelled) timer = setTimeout(() => void poll(), 10000);
    }
    timer = setTimeout(() => void poll(), 5000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [canManage, runtimes, checkSessionStatus, refetchRuntimes]);

  return (
    <FlinkRuntimeContent
      checkingRuntimeId={checkingRuntimeId}
      canManage={canManage}
      initialLoading={initialLoading}
      mutating={mutating}
      onCheck={handleCheckRuntime}
      onCheckGateway={handleCheckGateway}
      onCreate={handleCreateRuntime}
      onDelete={handleDeleteRuntime}
      onUpdate={handleUpdateRuntime}
      onSession={handleSession}
      onForceCleanup={handleForceCleanup}
      onGateway={handleGateway}
      forceCleanupPending={forceCleanupSession.isPending}
      runtimes={runtimes}
    />
  );
}
