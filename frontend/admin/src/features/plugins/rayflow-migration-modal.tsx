'use client';

import { useWorkspaceFlinkRuntimes } from '@/shared/api/use-workspace-flink-runtimes';
import { Loader2, Play, RefreshCw, Settings2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import {
  compareConfiguredFlinkJobSource,
  getFlinkJobComparisonSource,
  importFlinkJobSource,
  type JobSourceNamesRequest,
} from '@/shared/api';
import { Button, Modal, Select, Tooltip } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import { useTenantStore } from '@/stores/tenant-store';
const IMPORT_BATCH_SIZE = 100;

export function RayFlowMigrationModal({
  open,
  onOpenChange,
  onConfigure,
  canMigrate,
  canConfigure = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfigure: () => void;
  canMigrate?: boolean;
  canConfigure?: boolean;
}) {
  const mayMigrate = canMigrate ?? false;
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [syncing, setSyncing] = useState(false);
  const [clusterId, setClusterId] = useState('');
  const [existingJobStrategy, setExistingJobStrategy] = useState<NonNullable<JobSourceNamesRequest['existingJobStrategy']>>('SQL_ONLY');
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const comparison = useQuery({
    queryKey: ['rayflow-migration-source', tenantSlug],
    enabled: open,
    queryFn: async ({ signal }) => {
      const source = await getFlinkJobComparisonSource({ signal });
      return {
        sourceReady: Boolean(source),
        data: source ? await compareConfiguredFlinkJobSource({ signal }) : null,
      };
    },
  });
  const loading = comparison.isFetching;
  const sourceReady = comparison.data?.sourceReady ?? false;
  const data = comparison.data?.data;
  const runtimes = useWorkspaceFlinkRuntimes(open);
  const runtimeOptions = useMemo(
    () => [
      { label: '请选择目标运行时', value: '' },
      ...(runtimes.data ?? [])
        .filter((runtime) => runtime.id)
        .map((runtime) => ({
          label: `${runtime.clusterName ?? `运行时 ${runtime.id}`} · ${runtime.clusterType === 'kubernetes' ? 'K8s' : 'Standalone'}`,
          value: String(runtime.id),
        })),
    ],
    [runtimes.data],
  );
  async function refreshSourceJobs() {
    setSelected(new Set());
    await comparison.refetch();
  }
  const items = useMemo(
    () =>
      (data?.items ?? []).filter(
        (item) =>
          item.productionJobType && ['SQL', 'JAR'].includes(item.productionJobType) &&
          `${item.jobName ?? ''} ${item.jobGroup ?? ''}`.toLowerCase().includes(keyword.trim().toLowerCase()),
      ),
    [data?.items, keyword],
  );
  const names = items.map((item) => item.jobName).filter((name): name is string => Boolean(name));
  const selectedItems = (data?.items ?? []).filter((item) => item.jobName && selected.has(item.jobName));
  const needsRuntime = existingJobStrategy === 'OVERWRITE' || selectedItems.some((item) => !item.localJobType);
  const allSelected = names.length > 0 && names.every((name) => selected.has(name));
  function toggle(name?: string) {
    if (!name) return;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function toggleAll() {
    setSelected((current) => {
      const next = new Set(current);
      if (allSelected) names.forEach((name) => next.delete(name));
      else names.forEach((name) => next.add(name));
      return next;
    });
  }
  async function syncSelected() {
    if (!selected.size) return;
    if (needsRuntime && !clusterId) {
      toast.error('请选择目标 Flink 运行时');
      return;
    }
    setSyncing(true);
    let completedCount = 0;
    const migrationWarnings: string[] = [];
    try {
      const selectedNames = [...selected];
      for (let offset = 0; offset < selectedNames.length; offset += IMPORT_BATCH_SIZE) {
        const batch = selectedNames.slice(offset, offset + IMPORT_BATCH_SIZE);
        const result = await importFlinkJobSource({ jobNames: batch, clusterId: needsRuntime ? Number(clusterId) : undefined, existingJobStrategy });
        completedCount += result.importedCount ?? batch.length;
        migrationWarnings.push(...(result.warnings ?? []));
      }
      const warning = migrationWarnings.length ? `；${[...new Set(migrationWarnings)].join('；')}` : '';
      toast.success(`迁移完成，处理 ${completedCount} 个作业${warning}`);
      await refreshSourceJobs();
    } catch (error) {
      const message = getErrorMessage(error, '迁移作业失败');
      toast.error(completedCount
        ? `已迁移 ${completedCount} 个作业，后续批次失败：${message}`
        : message);
      if (completedCount) await refreshSourceJobs();
    } finally {
      setSyncing(false);
    }
  }
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="RayFlow 作业迁移"
      description="目标不存在时新建作业；目标已存在时，按所选方式更新当前作业。迁移更新草稿，发布版本后上线。"
      size="wide"
      showFooter={false}
      className="h-[min(820px,90dvh)]"
      bodyClassName="flex min-h-0 flex-col overflow-hidden p-0 sm:p-0"
      closeDisabled={syncing}
    >
      {comparison.isError ? (
        <div role="alert" className="space-y-3 py-12 text-center text-sm text-red-600">
          <p>{getErrorMessage(comparison.error, '读取来源 RayFlow 作业失败')}</p>
          <Button disabled={loading} onClick={() => void refreshSourceJobs()}>
            重试
          </Button>
        </div>
      ) : !sourceReady && !loading ? (
        <div className="py-12 text-center text-sm text-muted-foreground">
          <p>尚未配置来源 RayFlow。</p>
          {canConfigure ? <Button className="mt-4" variant="primary" onClick={onConfigure}>
            <Settings2 className="h-4 w-4" />
            去配置
          </Button> : null}
        </div>
      ) : (
        <section className="flex min-h-0 flex-1 flex-col">
          {mayMigrate ? <div className="grid shrink-0 gap-4 border-b border-border-subtle bg-slate-50/60 px-4 py-4 sm:grid-cols-2 sm:px-6">
            <div className="min-w-0 space-y-2">
              <div className="text-xs font-semibold text-slate-700">已有作业处理</div>
              <Select
                className="w-full"
                disabled={loading || syncing}
                aria-label="已有作业处理"
                value={existingJobStrategy}
                onValueChange={(value) => setExistingJobStrategy(value as NonNullable<JobSourceNamesRequest['existingJobStrategy']>)}
                options={[
                  { value: 'SQL_ONLY', label: '仅更新 SQL，保留目标配置' },
                  { value: 'OVERWRITE', label: '覆盖作业 SQL 与配置' },
                ]}
              />
              <p className="text-xs leading-5 text-muted-foreground">
                {existingJobStrategy === 'SQL_ONLY'
                  ? '只替换同目录同名作业的 SQL，保留运行时、资源、依赖和告警配置。已有 JAR 作业请选择覆盖。'
                  : '替换同目录同名作业的 SQL/JAR 定义和可迁移配置，保留作业 ID、历史版本及当前运行实例。'}
              </p>
            </div>
            <div className="min-w-0 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                目标运行时
                <span className="font-normal text-muted-foreground">新建或覆盖时使用</span>
              </div>
              <Select
                className="w-full"
                disabled={!needsRuntime || Boolean(loading || syncing) || runtimes.isLoading}
                loading={runtimes.isLoading}
                loadingText="正在读取运行时…"
                onValueChange={setClusterId}
                options={runtimeOptions}
                placeholder="选择 Flink 运行时"
                aria-label="目标运行时"
                value={clusterId}
              />
              <p className="text-xs leading-5 text-muted-foreground">
                {needsRuntime
                  ? '为新建或覆盖的作业指定本环境运行时；仅更新 SQL 的作业仍保留原运行时。'
                  : selected.size ? '本次仅更新已有作业的 SQL，无需选择运行时。' : '选择作业后，需要新建或覆盖时再指定运行时。'}
              </p>
            </div>
          </div> : null}
          <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border-subtle px-4 py-3 sm:px-6">
            <div className="mr-auto flex items-center gap-2">
              <strong className="text-sm text-slate-800">来源作业</strong>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">{items.length} 个</span>
            </div>
            <input
              className="h-9 min-w-0 flex-1 rounded-lg border border-border px-3 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/10 sm:max-w-72"
              aria-label="搜索来源作业"
              placeholder="搜索作业名称或目录"
              disabled={syncing}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
            <Button variant="secondary" disabled={loading || syncing} onClick={() => void refreshSourceJobs()}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}刷新
            </Button>
          </div>
          {loading ? (
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center py-12 text-center text-sm text-muted-foreground">
              <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
              正在读取来源作业…
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full min-w-[680px] table-fixed text-left text-sm">
                <colgroup>
                  <col className="w-12" />
                  <col />
                  <col className="w-24" />
                  <col className="w-40" />
                  <col className="w-40" />
                </colgroup>
                <thead className="sticky top-0 z-10 bg-slate-50 text-xs text-muted-foreground">
                  <tr>
                    <th className="w-12 px-4 py-3">
                      {mayMigrate ? <input
                        type="checkbox"
                        aria-label="全选筛选结果中的来源作业"
                        checked={allSelected}
                        disabled={syncing || !names.length}
                        onChange={toggleAll}
                      /> : null}
                    </th>
                    <th className="px-4 py-3">作业</th>
                    <th className="px-4 py-3">类型</th>
                    <th className="px-4 py-3">目录</th>
                    <th className="px-4 py-3">本次处理</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.key ?? item.jobName} className={`border-t border-border-subtle transition-colors ${item.jobName && selected.has(item.jobName) ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'}`}>
                      <td className="px-4 py-3">
                        {mayMigrate ? <input
                          type="checkbox"
                          disabled={syncing}
                          aria-label={`选择作业 ${item.jobName ?? '未命名'}`}
                          checked={Boolean(item.jobName && selected.has(item.jobName))}
                          onChange={() => toggle(item.jobName)}
                        /> : null}
                      </td>
                      <td className="px-4 py-3 font-semibold"><Tooltip asChild content={item.jobName}><div className="truncate">{item.jobName}</div></Tooltip></td>
                      <td className="px-4 py-3 text-muted-foreground">{item.productionJobType}</td>
                      <td className="px-4 py-3 text-muted-foreground"><Tooltip asChild content={item.jobGroup || '根目录'}><div className="truncate">{item.jobGroup || '根目录'}</div></Tooltip></td>
                      <td className="px-4 py-3 text-xs">
                        <span className={`inline-flex whitespace-nowrap rounded-md px-2 py-1 font-medium ${!item.localJobType ? 'bg-emerald-50 text-emerald-700' : existingJobStrategy === 'OVERWRITE' ? 'bg-amber-50 text-amber-700' : item.localJobType === 'SQL' && item.productionJobType === 'SQL' ? 'bg-blue-50 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                        {!item.localJobType ? '新建作业' : existingJobStrategy === 'OVERWRITE'
                          ? '覆盖 SQL 与配置' : item.localJobType === 'SQL' && item.productionJobType === 'SQL'
                            ? '仅更新 SQL' : '请选择覆盖作业'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {!items.length ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-12 text-center text-sm text-muted-foreground">
                        没有可迁移的来源作业
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border-subtle bg-slate-50/60 px-4 py-3 sm:px-6">
            {!mayMigrate ? <div className="text-xs text-muted-foreground">只读查看模式</div> : <>
            <div className="space-y-1">
              <div className="text-xs font-medium text-slate-700">
                已选 <strong className="text-primary">{selected.size}</strong> 个
                {selected.size > 0 ? <span className="ml-2 text-muted-foreground">新建 {selectedItems.filter((item) => !item.localJobType).length} 个 · 更新 {selectedItems.filter((item) => item.localJobType).length} 个</span> : null}
              </div>
              <p className="text-xs text-muted-foreground">迁移后需发布版本上线；每批最多处理 {IMPORT_BATCH_SIZE} 个作业。</p>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <Button disabled={syncing} onClick={() => onOpenChange(false)}>关闭</Button>
              <Button
                variant="primary"
                disabled={!selected.size || (needsRuntime && !clusterId) || loading || syncing || comparison.isError}
                onClick={() => void syncSelected()}
              >
                {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                {syncing ? '迁移中…' : '迁移选中'}
              </Button>
            </div>
            </>}
          </div>
        </section>
      )}
    </Modal>
  );
}
