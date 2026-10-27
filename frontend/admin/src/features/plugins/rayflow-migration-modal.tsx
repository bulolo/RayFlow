'use client';

import { Loader2, Play, RefreshCw, Settings2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import {
  compareConfiguredFlinkJobSource,
  getFlinkJobComparisonSource,
  importFlinkJobSource,
  useListFlinkRuntimes,
} from '@/shared/api';
import { Button, Modal, Select } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import { useTenantStore } from '@/stores/tenant-store';
const IMPORT_BATCH_SIZE = 100;

export function RayFlowMigrationModal({
  open,
  onOpenChange,
  onConfigure,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfigure: () => void;
}) {
  const [keyword, setKeyword] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [syncing, setSyncing] = useState(false);
  const [clusterId, setClusterId] = useState('');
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
  const runtimes = useListFlinkRuntimes(undefined, { query: { enabled: open } });
  const runtimeOptions = useMemo(
    () => [
      { label: '请选择目标运行时', value: '' },
      ...(runtimes.data?.list ?? [])
        .filter((runtime) => runtime.id)
        .map((runtime) => ({
          label: `${runtime.clusterName ?? `运行时 ${runtime.id}`} · ${runtime.clusterType === 'kubernetes' ? 'K8s' : 'Standalone'}`,
          value: String(runtime.id),
        })),
    ],
    [runtimes.data?.list],
  );
  async function refreshSourceJobs() {
    setSelected(new Set());
    await comparison.refetch();
  }
  const items = useMemo(
    () =>
      (data?.items ?? []).filter(
        (item) =>
          item.productionJobType &&
          `${item.jobName ?? ''} ${item.jobGroup ?? ''}`.toLowerCase().includes(keyword.trim().toLowerCase()),
      ),
    [data?.items, keyword],
  );
  const names = items.map((item) => item.jobName).filter((name): name is string => Boolean(name));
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
    if (!clusterId) {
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
        const result = await importFlinkJobSource({ jobNames: batch, clusterId: Number(clusterId) });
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
      description="从已配置的另一套 RayFlow 开放 API 读取作业，选择后迁移到当前工作空间。"
      size="wide"
      showSubmit={false}
      cancelLabel="关闭"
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
          <Button className="mt-4" variant="primary" onClick={onConfigure}>
            <Settings2 className="h-4 w-4" />
            去配置
          </Button>
        </div>
      ) : (
        <section className="overflow-hidden rounded-xl border border-border">
          <div className="flex flex-wrap items-center gap-3 border-b border-border bg-white px-4 py-3">
            <strong>来源作业</strong>
            <span className="text-xs text-muted-foreground">
              共 {items.length} 个，已选 {selected.size} 个；自动按每批 {IMPORT_BATCH_SIZE} 个迁移
            </span>
            <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
              <span className="shrink-0">目标运行时</span>
              <Select
                className="w-64"
                disabled={Boolean(loading || syncing) || runtimes.isLoading}
                loading={runtimes.isLoading}
                loadingText="正在读取运行时…"
                onValueChange={setClusterId}
                options={runtimeOptions}
                placeholder="选择 Flink 运行时"
                value={clusterId}
              />
            </div>
            <input
              className="ml-auto h-9 w-64 rounded-lg border border-border px-3 text-sm"
              aria-label="搜索来源作业"
              placeholder="搜索作业"
              disabled={syncing}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
            <Button variant="secondary" disabled={loading || syncing} onClick={() => void refreshSourceJobs()}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}刷新
            </Button>
            <Button
              variant="primary"
              disabled={!selected.size || !clusterId || loading || syncing || comparison.isError}
              onClick={() => void syncSelected()}
            >
              {syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}迁移选中
            </Button>
          </div>
          {loading ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" />
              正在读取来源作业…
            </div>
          ) : (
            <div className="max-h-[55vh] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs text-muted-foreground">
                  <tr>
                    <th className="w-12 px-4 py-3">
                      <input
                        type="checkbox"
                        aria-label="全选筛选结果中的来源作业"
                        checked={allSelected}
                        disabled={syncing || !names.length}
                        onChange={toggleAll}
                      />
                    </th>
                    <th className="px-4 py-3">作业</th>
                    <th className="px-4 py-3">类型</th>
                    <th className="px-4 py-3">目录</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.key ?? item.jobName} className="border-t border-border-subtle">
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          disabled={syncing}
                          aria-label={`选择作业 ${item.jobName ?? '未命名'}`}
                          checked={Boolean(item.jobName && selected.has(item.jobName))}
                          onChange={() => toggle(item.jobName)}
                        />
                      </td>
                      <td className="px-4 py-3 font-semibold">{item.jobName}</td>
                      <td className="px-4 py-3 text-muted-foreground">{item.productionJobType}</td>
                      <td className="px-4 py-3 text-muted-foreground">{item.jobGroup || '根目录'}</td>
                    </tr>
                  ))}
                  {!items.length ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-12 text-center text-sm text-muted-foreground">
                        没有可迁移的来源作业
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </Modal>
  );
}
