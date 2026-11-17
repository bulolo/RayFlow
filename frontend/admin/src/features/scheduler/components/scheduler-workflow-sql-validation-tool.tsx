'use client';

import { useMemo, useRef, useState } from 'react';
import { FileCheck2, LoaderCircle } from 'lucide-react';
import { Badge, Button, Modal, Tooltip } from '@/components/ui';
import type { WorkflowNode } from '@/features/scheduler/types';
import { prepareSchedulerWorkflowSqlValidation, validateFlinkSql } from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';

type RowStatus = 'PREPARING' | 'PENDING' | 'CHECKING' | 'PASS' | 'FAIL' | 'SKIPPED';
type ValidationRow = {
  nodeId: string;
  jobId?: number;
  jobName: string;
  status: RowStatus;
  versionName?: string;
  runtimeName?: string;
  message?: string;
  canRetry?: boolean;
};
type PreparedJob = {
  status: 'PENDING' | 'FAIL' | 'SKIPPED';
  versionName?: string;
  runtimeName?: string;
  message?: string;
  clusterId?: number;
  runtimeMode?: string;
  sql?: string;
};

const statusText: Record<RowStatus, string> = {
  PREPARING: '读取中',
  PENDING: '待校验',
  CHECKING: '校验中',
  PASS: '通过',
  FAIL: '失败',
  SKIPPED: '跳过',
};

function statusTone(status: RowStatus): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'PASS') return 'success';
  if (status === 'FAIL') return 'danger';
  if (status === 'SKIPPED') return 'warning';
  if (status === 'CHECKING') return 'info';
  return 'neutral';
}

export function SchedulerWorkflowSqlValidationTool({
  nodes,
  isRunning,
  variables,
}: {
  nodes: WorkflowNode[];
  isRunning: boolean;
  variables: Record<string, string>;
}) {
  const sqlNodes = useMemo(() => nodes.filter((node) => node.nodeType === 'FLINK' && node.type === 'SQL'), [nodes]);
  const [open, setOpen] = useState(false);
  const [validating, setValidating] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);
  const [retryingNodeId, setRetryingNodeId] = useState<string | null>(null);
  const [rows, setRows] = useState<ValidationRow[]>([]);
  const preparedJobsRef = useRef(new Map<number, PreparedJob>());
  const passCount = rows.filter((row) => row.status === 'PASS').length;
  const failCount = rows.filter((row) => row.status === 'FAIL').length;
  const skippedCount = rows.filter((row) => row.status === 'SKIPPED').length;

  const updateRow = (nodeId: string, updates: Partial<ValidationRow>) => {
    setRows((current) => current.map((row) => row.nodeId === nodeId ? { ...row, ...updates } : row));
  };

  async function openReport() {
    if (sqlNodes.length === 0 || isRunning || validating || preparing || retryingNodeId) return;
    const initialRows = sqlNodes.map((node) => ({
      nodeId: node.id,
      jobId: node.jobId,
      jobName: node.jobName,
      status: 'PREPARING' as const,
    }));
    preparedJobsRef.current.clear();
    setHasStarted(false);
    setRows(initialRows);
    setOpen(true);
    setPreparing(true);
    for (const node of sqlNodes) {
      if (!node.executionEnabled) {
        updateRow(node.id, { status: 'SKIPPED', message: '节点已禁用，跳过校验。' });
        continue;
      }
      if (!node.jobId) {
        updateRow(node.id, { status: 'FAIL', message: '节点没有关联作业。' });
        continue;
      }
    }
    const jobIds = [...new Set(sqlNodes.filter((node) => node.executionEnabled && node.jobId).map((node) => node.jobId as number))];
    if (jobIds.length === 0) {
      setPreparing(false);
      return;
    }
    try {
      const targets = await prepareSchedulerWorkflowSqlValidation({ jobIds });
      preparedJobsRef.current = new Map(targets.flatMap((target) => {
        if (!target.jobId) return [];
        const status: PreparedJob['status'] = target.status === 'PENDING'
          ? 'PENDING'
          : target.status === 'SKIPPED' ? 'SKIPPED' : 'FAIL';
        return [[target.jobId, {
          status,
          versionName: target.versionName,
          runtimeName: target.runtimeName,
          message: target.message,
          clusterId: target.clusterId,
          runtimeMode: target.runtimeMode,
          sql: target.sql,
        } as PreparedJob]];
      }));
      for (const node of sqlNodes) {
        if (!node.executionEnabled || !node.jobId) continue;
        const prepared = preparedJobsRef.current.get(node.jobId);
        updateRow(node.id, prepared ? {
          status: prepared.status,
          versionName: prepared.versionName,
          runtimeName: prepared.runtimeName,
          message: prepared.message,
          canRetry: prepared.status === 'PENDING',
        } : { status: 'FAIL', message: '后端没有返回该作业的运行时预检结果。' });
      }
    } catch (error) {
      for (const node of sqlNodes) {
        if (node.executionEnabled && node.jobId) {
          const prepared = { status: 'FAIL' as const, message: getErrorMessage(error, '读取作业运行时预检失败') };
          preparedJobsRef.current.set(node.jobId, prepared);
          updateRow(node.id, { status: prepared.status, message: prepared.message, canRetry: false });
        }
      }
    } finally {
      setPreparing(false);
    }
  }

  async function runValidation() {
    if (sqlNodes.length === 0 || isRunning || validating || preparing || retryingNodeId) return;
    setHasStarted(true);
    setValidating(true);

    // Repeated nodes that reference the same job share one validation result.
    const resultByJobId = new Map<number, Omit<ValidationRow, 'nodeId' | 'jobId' | 'jobName'>>();
    for (const node of sqlNodes) {
      if (!node.executionEnabled) {
        updateRow(node.id, { status: 'SKIPPED', message: '节点已禁用，跳过校验。' });
        continue;
      }
      if (!node.jobId) {
        updateRow(node.id, { status: 'FAIL', message: '节点没有关联作业。' });
        continue;
      }
      const cached = resultByJobId.get(node.jobId);
      if (cached) {
        updateRow(node.id, cached);
        continue;
      }

      updateRow(node.id, { status: 'CHECKING' });
      let rowResult: Omit<ValidationRow, 'nodeId' | 'jobId' | 'jobName'>;
      try {
        const prepared = preparedJobsRef.current.get(node.jobId);
        if (!prepared) {
          rowResult = { status: 'FAIL', message: '尚未读取作业发布版本，请关闭弹窗后重新打开。' };
        } else if (prepared.status !== 'PENDING' || !prepared.clusterId || !prepared.sql?.trim()) {
          rowResult = prepared;
        } else {
          const result = await validateFlinkSql({
            clusterId: prepared.clusterId,
            sql: prepared.sql,
            runtimeMode: prepared.runtimeMode ?? 'STREAMING',
            variables,
          });
          const errors = (result.results ?? [])
            .filter((statement) => statement.error)
            .map((statement) => `第 ${statement.index ?? '?'} 条：${statement.error}`)
            .join('\n');
          const fallbackRuntime = result.message?.includes('内置 Flink SQL Gateway') ?? false;
          rowResult = {
            status: result.valid ? 'PASS' : 'FAIL',
            versionName: prepared.versionName,
            runtimeName: fallbackRuntime ? 'RayFlow 全局运行时「内置」' : prepared.runtimeName,
            message: errors || result.message || (result.valid ? 'SQL 校验通过' : 'SQL 校验失败'),
          };
        }
      } catch (error) {
        rowResult = { status: 'FAIL', message: getErrorMessage(error, 'SQL 校验请求失败') };
      }
      resultByJobId.set(node.jobId, rowResult);
      updateRow(node.id, rowResult);
    }
    setValidating(false);
  }

  async function retryValidation(nodeId: string) {
    const node = sqlNodes.find((item) => item.id === nodeId);
    if (!node?.jobId || validating || preparing || retryingNodeId) return;
    const prepared = preparedJobsRef.current.get(node.jobId);
    if (!prepared) return;
    setRetryingNodeId(nodeId);
    updateRow(nodeId, { status: 'CHECKING', message: undefined });
    if (prepared.status !== 'PENDING' || !prepared.clusterId || !prepared.sql?.trim()) {
      updateRow(nodeId, prepared);
      setRetryingNodeId(null);
      return;
    }
    try {
      const result = await validateFlinkSql({
        clusterId: prepared.clusterId,
        sql: prepared.sql,
        runtimeMode: prepared.runtimeMode ?? 'STREAMING',
        variables,
      });
      const errors = (result.results ?? [])
        .filter((statement) => statement.error)
        .map((statement) => `第 ${statement.index ?? '?'} 条：${statement.error}`)
        .join('\n');
      const fallbackRuntime = result.message?.includes('内置 Flink SQL Gateway') ?? false;
      updateRow(nodeId, {
        status: result.valid ? 'PASS' : 'FAIL',
        versionName: prepared.versionName,
        runtimeName: fallbackRuntime ? 'RayFlow 全局运行时「内置」' : prepared.runtimeName,
        message: errors || result.message || (result.valid ? 'SQL 校验通过' : 'SQL 校验失败'),
      });
    } catch (error) {
      updateRow(nodeId, { status: 'FAIL', message: getErrorMessage(error, 'SQL 校验请求失败') });
    } finally {
      setRetryingNodeId(null);
    }
  }

  const canStartValidation = rows.some((row) => row.status === 'PENDING');

  const tooltip = sqlNodes.length === 0
    ? '当前工作流没有 Flink SQL 节点'
    : isRunning
      ? '工作流运行中，暂不能进行 SQL 校验'
      : '一键校验 Flink SQL';

  return <>
    <Tooltip asChild content={tooltip}>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={openReport}
        disabled={sqlNodes.length === 0 || isRunning || validating || preparing || Boolean(retryingNodeId)}
        className="h-7 gap-1.5 px-2 text-[11px] font-semibold"
      >
        {validating ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <FileCheck2 className="h-3.5 w-3.5" />}
        一键 SQL 校验
      </Button>
    </Tooltip>
    <Modal
      open={open}
      onOpenChange={(nextOpen) => { if (!validating && !preparing && !retryingNodeId) setOpen(nextOpen); }}
      title="Flink SQL 校验报告"
      description="校验工作流中 Flink SQL 节点的最新已发布版本，并应用当前工作流变量；不会启动 Flink Application 作业。"
      size="wide"
      closeDisabled={validating || preparing || Boolean(retryingNodeId)}
      submitLabel={preparing ? '正在读取版本和运行时…' : '开始校验'}
      submitLoading={validating}
      submitDisabled={validating || preparing || Boolean(retryingNodeId) || !canStartValidation}
      onSubmit={runValidation}
      bodyClassName="max-h-[70vh] overflow-auto"
    >
      {!hasStarted ? (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
          <p>将使用各作业最新已发布版本对应的 Flink 运行时进行校验。K8s Application 已配置 SQL Gateway 时使用该运行时；未配置时回退到 RayFlow 全局运行时「内置」。</p>
        </div>
      ) : null}
      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        <Badge tone="success">通过 {passCount}</Badge>
        <Badge tone="danger">失败 {failCount}</Badge>
        <Badge tone="warning">跳过 {skippedCount}</Badge>
        {preparing ? <Badge tone="info">正在读取版本和运行时</Badge> : validating || retryingNodeId ? <Badge tone="info">正在校验</Badge> : null}
      </div>
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-slate-50 text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-semibold">节点 / 作业</th>
              <th className="px-3 py-2 font-semibold">发布版本</th>
              <th className="px-3 py-2 font-semibold">校验运行时</th>
              <th className="px-3 py-2 font-semibold">结果</th>
              <th className="px-3 py-2 font-semibold">说明</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border bg-white">
            {rows.map((row) => (
              <tr key={row.nodeId} className="align-top">
                <td className="max-w-56 px-3 py-2">
                  <div className="font-medium text-foreground">{row.jobName || '未命名作业'}</div>
                  <div className="mt-1 text-[10px] text-muted-foreground">节点 {row.nodeId}</div>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{row.versionName ?? '—'}</td>
                <td className="px-3 py-2 text-muted-foreground">{row.runtimeName ?? '—'}</td>
                <td className="px-3 py-2">
                  <Badge tone={statusTone(row.status)}>{statusText[row.status]}</Badge>
                  {hasStarted && row.status !== 'PREPARING' && row.status !== 'SKIPPED' && row.canRetry ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => void retryValidation(row.nodeId)}
                      disabled={validating || preparing || Boolean(retryingNodeId) || row.status === 'CHECKING'}
                      className="mt-1 h-6 px-1.5 text-[10px] text-primary"
                    >
                      重新校验
                    </Button>
                  ) : null}
                </td>
                <td className="max-w-lg whitespace-pre-wrap break-words px-3 py-2 text-muted-foreground">{row.message ?? '等待校验'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11px] leading-5 text-amber-700">若 SQL 包含 CREATE / ALTER / DROP 等 DDL，现有校验接口会将这些语句发送到对应 SQL Gateway 会话；请确认运行时连接的 Catalog 环境允许执行。</p>
    </Modal>
  </>;
}
