'use client';

import { useWorkspaceFlinkRuntimes } from '@/shared/api/use-workspace-flink-runtimes';
import { Loader2, Play, RefreshCw, Search, Unplug } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from '@/lib/toast';
import {
  getStreamParkMigrationSource,
  listStreamParkSourceJobs,
  migrateStreamParkJobs,
  previewStreamParkMigration,
  TENANT_HEADER,
  type StreamParkMigrationResultResponse,
  type StreamParkSourceJobResponse,
} from '@/shared/api';
import { Button, ConfirmModal, Modal, Select } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';

const MAX_MIGRATION_JOBS = 2000;

export function StreamParkMigrationModal({
  open,
  onOpenChange,
  workspaceKey,
  canMigrate,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceKey?: string | null;
  canMigrate: boolean;
}) {
  const [configured, setConfigured] = useState(false);
  const [jobs, setJobs] = useState<StreamParkSourceJobResponse[]>([]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [keyword, setKeyword] = useState('');
  const [busy, setBusy] = useState<'load' | 'preview' | 'migrate' | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [preview, setPreview] = useState<StreamParkMigrationResultResponse | null>(null);
  const [overwriteConfirmed, setOverwriteConfirmed] = useState(false);
  const [rewriteLegacyWarehouse, setRewriteLegacyWarehouse] = useState(true);
  const [selectedClusterId, setSelectedClusterId] = useState('');
  const runtimes = useWorkspaceFlinkRuntimes(open && configured);
  const runtimeOptions = useMemo(() => [
    { label: '自动选择（按作业类型）', value: '' },
    ...(runtimes.data ?? []).filter((runtime) => runtime.id).map((runtime) => ({
      label: `${runtime.clusterName ?? `运行时 ${runtime.id}`} · ${runtime.clusterType === 'kubernetes' ? 'K8s' : 'Standalone'}`,
      value: String(runtime.id),
    })),
  ], [runtimes.data]);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      setBusy('load');
      setConfigured(false);
      setJobs([]);
      setSelected(new Set());
      setKeyword('');
      setSelectedClusterId('');
      setLoadFailed(false);
      setPreview(null);
      try {
        const value = await getStreamParkMigrationSource();
        if (!active) return;
        if (value) {
          setConfigured(true);
          const values = await listStreamParkSourceJobs();
          if (!active) return;
          setJobs(values);
        }
      } catch (error) {
        if (active) {
          setLoadFailed(true);
          toast.error(getErrorMessage(error, '读取 StreamPark 来源作业失败'));
        }
      } finally {
        if (active) setBusy(null);
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, workspaceKey]);

  async function refreshJobs() {
    setBusy('load');
    setLoadFailed(false);
    try {
      const values = await listStreamParkSourceJobs();
      setJobs(values);
      setSelected(new Set());
      toast.success(`已刷新，共读取到 ${values.length} 个作业`);
    } catch (error) {
      setLoadFailed(true);
      toast.error(getErrorMessage(error, '刷新 StreamPark 作业失败'));
    } finally {
      setBusy(null);
    }
  }

  const requestOptions = workspaceKey ? { headers: { [TENANT_HEADER]: workspaceKey } } : undefined;
  const conflicts = (preview?.targets ?? []).filter((target) => target.overwritesExisting);

  async function previewSelected() {
    if (!selected.size) return;
    setBusy('preview');
    setOverwriteConfirmed(false);
    setRewriteLegacyWarehouse(true);
    try {
      const result = await previewStreamParkMigration({
        jobNames: [...selected],
        clusterId: selectedClusterId ? Number(selectedClusterId) : undefined,
      }, requestOptions);
      setPreview(result);
    } catch (error) {
      toast.error(getErrorMessage(error, '无法预览 StreamPark 作业迁移'));
    } finally {
      setBusy(null);
    }
  }

  async function migrateSelected() {
    if (!preview?.targets?.length || (conflicts.length > 0 && !overwriteConfirmed)) return;
    const jobNames = preview.jobNames ?? [...selected];
    const targetClusterIds = Object.fromEntries(preview.targets.flatMap((target) =>
      target.jobName && target.clusterId ? [[target.jobName, target.clusterId] as const] : [],
    ));
    if (Object.keys(targetClusterIds).length !== jobNames.length) {
      toast.error('迁移预览缺少目标运行时，请重新预览');
      return;
    }
    setBusy('migrate');
    try {
      const result = await migrateStreamParkJobs({
        jobNames,
        targetClusterIds,
        rewriteLegacyWarehouse,
        overwriteJobNames: conflicts.flatMap((target) => target.jobName ? [target.jobName] : []),
      }, requestOptions);
      setPreview(null);
      toast.success(`迁移完成，共处理 ${result.migratedCount ?? jobNames.length} 个作业`);
    } catch (error) {
      toast.error(getErrorMessage(error, '迁移 StreamPark 作业失败'));
    } finally {
      setBusy(null);
    }
  }

  const visibleJobs = useMemo(() => {
    const value = keyword.trim().toLowerCase();
    if (!value) return jobs;
    return jobs.filter((job) => `${job.jobName ?? ''} ${job.tags ?? ''} ${job.description ?? ''}`.toLowerCase().includes(value));
  }, [jobs, keyword]);
  const allVisibleSelected = visibleJobs.length > 0
    && visibleJobs.every((job) => job.jobName && selected.has(job.jobName));
  const visibleUnselectedCount = visibleJobs.filter((job) => job.jobName && !selected.has(job.jobName)).length;
  const canToggleAllVisible = allVisibleSelected || selected.size + visibleUnselectedCount <= MAX_MIGRATION_JOBS;

  function toggleJob(jobName?: string) {
    if (!jobName) return;
    if (!selected.has(jobName) && selected.size >= MAX_MIGRATION_JOBS) {
      toast.error(`单次最多迁移 ${MAX_MIGRATION_JOBS} 个作业`);
      return;
    }
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(jobName)) next.delete(jobName);
      else next.add(jobName);
      return next;
    });
  }

  function toggleVisible() {
    setSelected((current) => {
      const next = new Set(current);
      for (const job of visibleJobs) {
        if (!job.jobName) continue;
        if (allVisibleSelected) next.delete(job.jobName); else next.add(job.jobName);
      }
      return next;
    });
  }

  return <><Modal
    open={open}
    onOpenChange={(nextOpen) => {
      if (!nextOpen) setPreview(null);
      onOpenChange(nextOpen);
    }}
    title="StreamPark 作业迁移"
    closeDisabled={busy === 'preview' || busy === 'migrate'}
    description="读取插件中已配置的 StreamPark 数据库来源，选择作业并迁移到当前工作空间。"
    size="wide"
    showSubmit={false}
    cancelLabel="关闭"
  >
    <div>
      <section className="overflow-hidden rounded-xl border border-border">
        <div className="flex flex-wrap items-center gap-3 border-b border-border bg-white px-4 py-3">
          <div className="font-bold">来源作业 <span className="ml-1 text-xs font-medium text-muted-foreground">共 {jobs.length} 个{canMigrate ? <>，已选 {selected.size} 个；单次最多迁移 {MAX_MIGRATION_JOBS} 个</> : null}</span></div>
          {canMigrate ? <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span className="shrink-0">目标运行时</span>
            <Select
              className="w-64"
              disabled={Boolean(busy) || runtimes.isLoading}
              loading={runtimes.isLoading}
              loadingText="正在读取运行时…"
              onValueChange={setSelectedClusterId}
              options={runtimeOptions}
              placeholder="选择 Flink 运行时"
              value={selectedClusterId}
            />
          </div> : null}
          <label className="relative ml-auto min-w-56">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <input className="h-9 w-full rounded-lg border border-border pl-9 pr-3 text-sm outline-none focus:border-primary" value={keyword} placeholder="搜索作业或标签" onChange={(event) => setKeyword(event.target.value)} />
          </label>
          <Button variant="secondary" disabled={Boolean(busy) || !configured} onClick={() => void refreshJobs()}>{busy === 'load' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}刷新</Button>
          {canMigrate ? <Button variant="primary" disabled={Boolean(busy) || selected.size === 0} onClick={() => void previewSelected()}>{busy === 'preview' || busy === 'migrate' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}迁移选中作业</Button> : null}
        </div>
        {!configured && busy !== 'load' ? <div className="flex flex-col items-center py-12 text-center text-sm text-muted-foreground"><Unplug className="mb-3 h-8 w-8 text-slate-300" />尚未配置数据库来源，请先关闭窗口并在插件中完成配置。</div> : !jobs.length ? <div className="py-12 text-center text-sm text-muted-foreground">{busy === 'load' ? '正在读取来源作业…' : loadFailed ? '来源作业读取失败，请检查插件配置后重试。' : '来源数据库中没有可迁移作业。'}</div> : <div className="max-h-[52vh] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs text-muted-foreground"><tr><th className="w-12 px-4 py-3">{canMigrate ? <input type="checkbox" aria-label="选择当前列表全部作业" disabled={!canToggleAllVisible} checked={allVisibleSelected} onChange={toggleVisible} /> : null}</th><th className="px-3 py-3">作业</th><th className="px-3 py-3">类型</th><th className="px-3 py-3">标签</th><th className="px-3 py-3">并行度</th></tr></thead>
            <tbody className="divide-y divide-border-subtle">{visibleJobs.map((job) => <tr key={job.jobName} className="hover:bg-slate-50"><td className="px-4 py-3">{canMigrate ? <input type="checkbox" aria-label={`选择 ${job.jobName}`} checked={Boolean(job.jobName && selected.has(job.jobName))} onChange={() => toggleJob(job.jobName)} /> : null}</td><td className="px-3 py-3"><div className="font-semibold">{job.jobName}</div>{job.description ? <div className="mt-1 max-w-xl truncate text-xs text-muted-foreground">{job.description}</div> : null}</td><td className="px-3 py-3">{job.jobType}</td><td className="px-3 py-3 text-xs text-muted-foreground">{job.tags || '-'}</td><td className="px-3 py-3">{job.parallelism ?? 1}</td></tr>)}</tbody>
          </table>
          {!visibleJobs.length ? <div className="py-10 text-center text-sm text-muted-foreground">没有符合搜索条件的作业</div> : null}
        </div>}
      </section>
    </div>
  </Modal>
  <ConfirmModal
    open={open && preview !== null}
    title="预览 StreamPark 迁移"
    confirmLabel="确认迁移"
    confirmDisabled={conflicts.length > 0 && !overwriteConfirmed}
    description={
      <div className="space-y-3">
        <ul className="max-h-56 space-y-1 overflow-auto">
          {(preview?.targets ?? []).map((target) => (
            <li key={target.jobName} className="flex justify-between gap-3">
              <span className="min-w-0 break-all">{target.jobName}</span>
              <span className="shrink-0">{target.clusterName ?? target.clusterId}{target.overwritesExisting ? ' · 覆盖' : ' · 新建'}</span>
            </li>
          ))}
        </ul>
        {conflicts.length > 0 && (
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={overwriteConfirmed} onChange={(event) => setOverwriteConfirmed(event.target.checked)} />
            确认覆盖预览中的 {conflicts.length} 个同名作业
          </label>
        )}
        {preview?.legacyWarehouseSource && preview.legacyWarehouseTarget && (
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={rewriteLegacyWarehouse} onChange={(event) => setRewriteLegacyWarehouse(event.target.checked)} />
            <span>将匹配的 Paimon 仓库地址从 <code>{preview.legacyWarehouseSource}</code> 改为 <code>{preview.legacyWarehouseTarget}</code></span>
          </label>
        )}
      </div>
    }
    size="lg"
    loading={busy === 'migrate'}
    onClose={() => setPreview(null)}
    onConfirm={migrateSelected}
  />
  </>;
}
