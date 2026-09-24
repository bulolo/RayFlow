'use client';
import { RemoteStateBadge } from './debezium-display';

import { Button, Modal, Tooltip } from '@/components/ui';
import { ResourceActionButton } from '@/features/resource-center/components/resource-action-button';
import type {
  DebeziumConnector,
  DebeziumRemoteConnector,
  DebeziumRemoteConnectorTask,
} from '@/features/resource-center/types/debezium-connectors';
import { getErrorMessage } from '@/lib/error-message';
import { Pause, Play, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import {
  AssociatedJobBadge,
  connectorClassDisplayName,
} from './debezium-display';

export function RemoteConnectorsModal({
  actionDisabled, connector, data, error, loading, onAction, onClose, onRefresh, onRestartTask,
}: {
  actionDisabled?: boolean;
  connector: DebeziumConnector | null;
  data: DebeziumRemoteConnector[];
  error: unknown;
  loading?: boolean;
  onAction: (action: 'pause' | 'resume' | 'restart' | 'delete', name?: string) => void;
  onClose: () => void;
  onRefresh: () => void;
  onRestartTask: (name: string | undefined, taskId: number | undefined) => void;
}) {
  const runningCount = data.filter((item) => item.state === 'RUNNING').length;
  const failedCount = data.filter(
    (item) => item.state === 'FAILED' || (item.tasks ?? []).some((task) => task.state === 'FAILED'),
  ).length;
  const refreshing = loading;

  return (
    <Modal
      bodyClassName="p-0"
      headerClassName="items-center px-4 py-2.5 sm:px-4"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      open={Boolean(connector)}
      showSubmit={false}
      size="fullscreen"
      title={connector?.connectorName ?? 'Debezium Connect 任务'}
    >
      <div className="grid min-h-0 h-full grid-rows-[auto_minmax(0,1fr)]">
        <div className="flex h-10 items-center justify-between gap-3 border-b border-border-subtle bg-slate-50 px-4">
          <Tooltip asChild content={connector?.connectUrl}>
            <div className="min-w-0 truncate text-xs font-bold text-slate-500">
              {connector?.connectUrl ?? '-'}
            </div>
          </Tooltip>
          <div className="flex shrink-0 items-center gap-2">
            <span className="text-xs font-semibold">远端任务 {runningCount}/{data.length}</span>
            <Button
              size="sm"
              className="h-7"
              onClick={onRefresh}
              disabled={Boolean(refreshing)}
            >
              <RefreshCw className={`mr-1 h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              刷新
            </Button>
          </div>
        </div>
        <div className="min-h-0 overflow-auto p-3">
          <>
              {!loading && !error ? (
                <div className="mb-3 flex flex-wrap gap-2 text-xs font-bold">
                  <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-slate-600">
                    总数 {data.length}
                  </span>
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-700">
                    运行 {runningCount}
                  </span>
                  {failedCount ? (
                    <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-red-700">
                      异常 {failedCount}
                    </span>
                  ) : null}
                </div>
              ) : null}
              {loading ? (
                <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">
                  正在读取 Debezium Connect 任务...
                </div>
              ) : null}
              {!loading && error ? (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                  {getErrorMessage(error, '读取 Debezium Connect 任务失败')}
                </div>
              ) : null}
              {!loading && !error && !data.length ? (
                <div className="rounded-lg border border-border-subtle px-4 py-8 text-center text-sm font-semibold text-muted-foreground">
                  该 Debezium Connect 当前没有 connector 任务。
                </div>
              ) : null}
              {!loading && !error && data.length ? (
                <div className="grid gap-2">
                  {data.map((item) => {
                    return (
                      <RemoteConnectorCard
                        key={item.name ?? item.connectorClass}
                        actionDisabled={actionDisabled}
                        associatedJobName={item.associatedJobName}
                        item={item}
                        onAction={onAction}
                        onRestartTask={onRestartTask}
                      />
                    );
                  })}
                </div>
              ) : null}
          </>
        </div>
      </div>
    </Modal>
  );
}

function RemoteConnectorCard({
  actionDisabled,
  associatedJobName,
  item,
  onAction,
  onRestartTask,
}: {
  actionDisabled?: boolean;
  associatedJobName?: string;
  item: DebeziumRemoteConnector;
  onAction: (action: 'pause' | 'resume' | 'restart' | 'delete', name?: string) => void;
  onRestartTask: (name: string | undefined, taskId: number | undefined) => void;
}) {
  return (
    <div className="rounded-lg border border-border-subtle bg-white p-3 shadow-sm">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <Tooltip asChild content={item.name}>
            <div className="truncate text-sm font-bold text-slate-900">{item.name ?? '-'}</div>
          </Tooltip>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <RemoteStateBadge state={item.state} />
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">
              {remoteConnectorTypeLabel(item.type)}
            </span>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">
              {connectorClassDisplayName(item.connectorClass)}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {item.state === 'PAUSED' ? (
            <ResourceActionButton
              disabled={actionDisabled || !item.name}
              label="恢复"
              onClick={() => onAction('resume', item.name)}
            >
              <Play className="h-3.5 w-3.5" />
            </ResourceActionButton>
          ) : (
            <ResourceActionButton
              disabled={actionDisabled || !item.name}
              label="暂停"
              onClick={() => onAction('pause', item.name)}
            >
              <Pause className="h-3.5 w-3.5" />
            </ResourceActionButton>
          )}
          <ResourceActionButton
            disabled={actionDisabled || !item.name}
            label="重启"
            onClick={() => onAction('restart', item.name)}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </ResourceActionButton>
          <ResourceActionButton
            disabled={actionDisabled || !item.name}
            tone="danger"
            label="卸载"
            onClick={() => onAction('delete', item.name)}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </ResourceActionButton>
        </div>
      </div>
      <div className="mt-2 grid gap-2 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">关联作业</div>
          <div className="mt-1">
            <AssociatedJobBadge jobName={associatedJobName} />
          </div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Worker</div>
          <div className="mt-1 break-all font-mono text-xs font-semibold text-slate-600">
            {item.workerId ?? '-'}
          </div>
        </div>
        <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Tasks</div>
          <div className="mt-1">
            <TaskSummary
              connectorName={item.name}
              disabled={actionDisabled}
              onRestartTask={onRestartTask}
              tasks={item.tasks ?? []}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

function TaskSummary({
  connectorName,
  disabled,
  onRestartTask,
  tasks,
}: {
  connectorName?: string;
  disabled?: boolean;
  onRestartTask: (name: string | undefined, taskId: number | undefined) => void;
  tasks: DebeziumRemoteConnectorTask[];
}) {
  if (!tasks.length) {
    return <span className="text-xs font-semibold text-slate-400">无 task 明细</span>;
  }
  const running = tasks.filter((task) => task.state === 'RUNNING').length;
  const failedTasks = tasks.filter((task) => task.state === 'FAILED' || task.trace);
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-bold text-slate-600">
          {running}/{tasks.length} 运行中
        </span>
        {failedTasks.length ? (
          <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-bold text-red-700">
            {failedTasks.length} 失败
          </span>
        ) : null}
      </div>
      {failedTasks.length
        ? failedTasks.map((task) => (
            <details
              key={task.id ?? `${task.workerId}-${task.state}`}
              className="rounded border border-red-100 bg-red-50 px-2 py-1 text-xs text-red-700"
            >
              <summary className="cursor-pointer font-bold">task {task.id ?? '-'} 异常详情</summary>
              <button
                type="button"
                disabled={disabled || task.id === undefined}
                onClick={() => onRestartTask(connectorName, task.id)}
                className="mt-2 rounded border border-red-200 bg-white px-2 py-1 text-xs font-bold text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                重启 task
              </button>
              <div className="mt-1 break-all text-red-500">{task.workerId ?? '-'}</div>
              {task.trace ? (
                <div className="mt-1 max-h-28 overflow-auto whitespace-pre-wrap">{task.trace}</div>
              ) : null}
            </details>
          ))
        : null}
    </div>
  );
}

function remoteConnectorTypeLabel(type?: string) {
  switch ((type ?? '').toLowerCase()) {
    case 'source':
      return '源端';
    case 'sink':
      return '目标端';
    default:
      return type || '-';
  }
}
