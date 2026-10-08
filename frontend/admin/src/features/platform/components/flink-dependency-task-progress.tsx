import { Badge, Button } from '@/components/ui';
import type { DependencyTask } from '@/shared/api/flink-dependencies';
import { dependencyActionLabels } from './flink-dependency-action-dialog';
import { dependencyStatusLabels, dependencySizeLabel, isDependencyTaskActive } from '../lib/flink-dependency-display';

export function FlinkDependencyTaskProgress({
  task,
  currentProfileId,
  canManage,
  busy,
  onDismiss,
  onRetry,
  onOpenRuntimes,
}: {
  task: DependencyTask;
  currentProfileId?: string;
  canManage: boolean;
  busy: boolean;
  onDismiss: () => void;
  onRetry: (componentIds: string[]) => void;
  onOpenRuntimes?: () => void;
}) {
  const active = isDependencyTaskActive(task.status);
  const failedCount = task.items.filter((item) => item.status === 'FAILED').length;
  const completed = task.items.filter((item) => ['SUCCEEDED', 'FAILED'].includes(item.status)).length;
  const runtimeManifestChanged = task.items.some(
    (item) => !item.message.startsWith('复用已发布版本，无需重新下载或发布副本'),
  );
  const canRetry = !busy
    && ['FAILED', 'INTERRUPTED'].includes(task.status)
    && task.profileId === currentProfileId
    && task.action !== 'CLEANUP';

  return (
    <section
      className="rounded-xl border border-border bg-slate-50/70 p-4"
      aria-label="依赖任务进度"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {dependencyActionLabels[task.action]} · {task.profileId.replace('flink-', 'Flink ')}
        </h3>
        <div className="flex items-center gap-2">
          <Badge tone={task.status === 'FAILED' ? 'danger' : task.status === 'SUCCEEDED' ? 'success' : 'info'}>
            {dependencyStatusLabels[task.status] ?? task.status} · 已处理 {completed}/{task.items.length}
            {failedCount ? ` · ${failedCount} 项失败` : ''}
          </Badge>
          {!active ? (
            <Button size="sm" variant="ghost" title="关闭任务结果" onClick={onDismiss}>
              关闭
            </Button>
          ) : null}
        </div>
      </div>

      {active ? (
        <progress
          aria-label="任务完成进度"
          className="mt-3 h-1.5 w-full accent-primary"
          value={completed}
          max={Math.max(1, task.items.length)}
        />
      ) : null}
      {task.action === 'PUBLISH_RUNTIME' && task.status === 'SUCCEEDED' && runtimeManifestChanged ? (
        <div
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-950"
          aria-label="内置运行时重启提示"
        >
          <p>启动清单已发布。当前内置 Flink 不会自动加载新清单；如需立即应用，请前往“内置运行时”执行重启。</p>
          {onOpenRuntimes ? (
            <Button size="sm" variant="secondary" onClick={onOpenRuntimes}>
              前往内置运行时
            </Button>
          ) : null}
        </div>
      ) : null}
      {task.status === 'INTERRUPTED' ? (
        <p className="mt-2 text-sm text-amber-700">任务因服务中断而停止，请重新发起。已准备文件会保留。</p>
      ) : null}

      <details className="mt-2 text-xs" open={active || failedCount > 0}>
        <summary className="cursor-pointer text-muted-foreground">
          查看 {task.items.length} 项执行明细
        </summary>
        <ul className="mt-3 max-h-40 space-y-2 overflow-y-auto text-xs">
          {task.items.map((item) => {
            const itemStatus = task.status === 'INTERRUPTED' && isDependencyTaskActive(item.status)
              ? 'INTERRUPTED'
              : item.status;
            return (
              <li key={item.id} className="flex flex-wrap justify-between gap-2">
                <span>{item.name}</span>
                <span className={item.status === 'FAILED' ? 'text-rose-600' : 'text-muted-foreground'}>
                  {dependencyStatusLabels[itemStatus] ?? itemStatus}
                  {item.status === 'RUNNING' && item.bytes > 0 ? ` · ${dependencySizeLabel(item.bytes)}` : ''}
                  {item.message ? ` · ${item.message}` : ''}
                </span>
              </li>
            );
          })}
        </ul>
      </details>

      {canRetry ? (
        <Button
          className="mt-3"
          size="sm"
          disabled={!canManage}
          onClick={() => onRetry(task.items
            .filter((item) => task.action === 'PUBLISH_RUNTIME' || item.status !== 'SUCCEEDED')
            .map((item) => item.id))}
        >
          {task.status === 'INTERRUPTED' ? '重试未完成项' : '重试失败项'}
        </Button>
      ) : null}
    </section>
  );
}
