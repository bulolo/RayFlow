'use client';

import { ArrowLeft, FileUp, GitCompare, Loader2, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  compareFlinkJobBaseline,
  getActiveFlinkJobBaseline,
  listFlinkJobBaselines,
  saveFlinkJobBaseline,
  type ComparisonItem as GeneratedComparisonItem,
  type FlinkJobBaselineResponse,
  type FlinkJobComparisonResponse,
  type FlinkJobExportDocument,
} from '@/shared/api';
import { Button, Modal } from '@/components/ui';
import { CodeMergeDiffView } from '@/features/development/components/code-merge-diff-view';
import { getErrorMessage } from '@/lib/error-message';
import { formatBackendUtcDateTime } from '@/lib/date';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
type ComparisonStatus = 'CHANGED' | 'TEST_ONLY' | 'PROD_ONLY' | 'IDENTICAL';
type DifferenceKind = 'SQL' | 'PARALLELISM' | 'EXECUTION_MODE' | 'FLINK_RESOURCES' | 'FLINK_CONFIG';
type Baseline = FlinkJobBaselineResponse & { id: number };
type ComparisonItem = Omit<GeneratedComparisonItem, 'key' | 'status' | 'differences'> & {
  key: string;
  status: ComparisonStatus;
  differences: DifferenceKind[];
};
type Comparison = {
  baseline: Baseline;
  localWorkspaceName?: string;
  productionWorkspaceName?: string;
  items: ComparisonItem[];
};

const STATUS_META: Record<ComparisonStatus, { className: string }> = {
  CHANGED: { className: 'border-amber-200 bg-amber-50 text-amber-800' },
  TEST_ONLY: { className: 'border-blue-200 bg-blue-50 text-blue-800' },
  PROD_ONLY: { className: 'border-violet-200 bg-violet-50 text-violet-800' },
  IDENTICAL: { className: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
};

const DIFFERENCE_LABEL: Record<DifferenceKind, string> = {
  SQL: 'SQL',
  PARALLELISM: '并行度',
  EXECUTION_MODE: '执行模式',
  FLINK_RESOURCES: 'Flink 运行资源',
  FLINK_CONFIG: '高级 Flink 配置',
};
const DIFFERENCE_KINDS = Object.keys(DIFFERENCE_LABEL) as DifferenceKind[];

const FLINK_RESOURCE_FIELDS = [
  { key: 'jobManagerMemory', label: 'JobManager 内存' },
  { key: 'jobManagerCpu', label: 'JobManager CPU' },
  { key: 'taskManagerMemory', label: 'TaskManager 内存' },
  { key: 'taskManagerCpu', label: 'TaskManager CPU' },
  { key: 'taskSlots', label: 'Task Slots' },
] as const;

function parseResources(value?: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function executionModeLabel(value?: string) {
  if (value === 'k8s-application') return 'K8s Application';
  if (value === 'standalone') return 'Standalone';
  return value || '未记录';
}

function statusLabel(status: ComparisonStatus, localWorkspaceName: string, productionWorkspaceName: string) {
  if (status === 'TEST_ONLY') return `仅存在于「${localWorkspaceName}」`;
  if (status === 'PROD_ONLY') return `仅存在于「${productionWorkspaceName}」`;
  if (status === 'CHANGED') return '有差异';
  return '完全一致';
}

function normalizeComparison(data: FlinkJobComparisonResponse): Comparison {
  if (!data.baseline?.id) throw new Error('差异对比结果缺少来源基线信息');
  const validStatuses = new Set<ComparisonStatus>(Object.keys(STATUS_META) as ComparisonStatus[]);
  const validDifferences = new Set<DifferenceKind>(Object.keys(DIFFERENCE_LABEL) as DifferenceKind[]);
  const items = (data.items ?? [])
    .filter((item): item is GeneratedComparisonItem & { key: string; status: ComparisonStatus } => (
      Boolean(item.key) && validStatuses.has(item.status as ComparisonStatus)
    ))
    .map((item) => ({
      ...item,
      key: item.key,
      status: item.status,
      differences: (item.differences ?? []).filter(
        (difference): difference is DifferenceKind => validDifferences.has(difference as DifferenceKind),
      ),
    }));
  return {
    baseline: { ...data.baseline, id: data.baseline.id },
    localWorkspaceName: data.localWorkspaceName,
    productionWorkspaceName: data.productionWorkspaceName,
    items,
  };
}

export function ProductionComparisonModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [baselines, setBaselines] = useState<Baseline[]>([]);
  const [selected, setSelected] = useState<ComparisonItem | null>(null);
  const [filter, setFilter] = useState<ComparisonStatus | 'ALL'>('ALL');
  const [keyword, setKeyword] = useState('');
  const [changesOnly, setChangesOnly] = useState(false);
  const [detailTab, setDetailTab] = useState<DifferenceKind>('SQL');
  const [ignoredDifferences, setIgnoredDifferences] = useState<Set<DifferenceKind>>(() => new Set());

  async function loadActive() {
    setLoading(true);
    try {
      const [{ activeBaseline: baseline }, history] = await Promise.all([
        getActiveFlinkJobBaseline(),
        listFlinkJobBaselines(),
      ]);
      setBaselines(history.filter((item): item is Baseline => Boolean(item.id)));
      if (!baseline?.id) {
        setComparison(null);
        return;
      }
      setComparison(normalizeComparison(await compareFlinkJobBaseline(baseline.id)));
    } catch (error) {
      toast.error(getErrorMessage(error, '读取来源基线失败'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(() => void loadActive(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  async function upload(file?: File) {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      toast.error('文件不能超过 10 MB');
      return;
    }
    setUploading(true);
    try {
      const document = JSON.parse(await file.text()) as FlinkJobExportDocument;
      if (document.kind !== 'RayFlowFlinkJobs' || document.schemaVersion !== 2 || !document.jobs?.some((job) => job.jobType === 'SQL')) {
        throw new Error('请选择现有“导出作业”功能生成且包含 SQL 作业的文件');
      }
      const now = new Date();
      const baseline = await saveFlinkJobBaseline({
        baselineName: `${document.sourceWorkspaceName || '来源工作空间'}草稿 ${now.toLocaleString('zh-CN', { hour12: false })}`,
        sourceFileName: file.name,
        document,
      });
      if (!baseline.id) throw new Error('来源基线保存成功但未返回 ID');
      const [result, history] = await Promise.all([
        compareFlinkJobBaseline(baseline.id),
        listFlinkJobBaselines(),
      ]);
      setComparison(normalizeComparison(result));
      setBaselines(history.filter((item): item is Baseline => Boolean(item.id)));
      setFilter('ALL');
      setSelected(null);
      toast.success('来源工作空间草稿已保存并完成对比');
    } catch (error) {
      toast.error(getErrorMessage(error, '来源基线上传失败'));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function selectBaseline(id: number) {
    setLoading(true);
    try {
      setComparison(normalizeComparison(await compareFlinkJobBaseline(id)));
      setFilter('ALL');
      setSelected(null);
    } catch (error) {
      toast.error(getErrorMessage(error, '读取历史来源基线失败'));
    } finally {
      setLoading(false);
    }
  }

  const displayedItems = useMemo(() => (comparison?.items ?? []).map((item) => {
    if (item.status !== 'CHANGED') return item;
    const differences = item.differences.filter((difference) => !ignoredDifferences.has(difference));
    return { ...item, differences, status: differences.length ? 'CHANGED' as const : 'IDENTICAL' as const };
  }), [comparison?.items, ignoredDifferences]);

  function toggleIgnoredDifference(difference: DifferenceKind) {
    setIgnoredDifferences((current) => {
      const next = new Set(current);
      if (next.has(difference)) next.delete(difference);
      else next.add(difference);
      return next;
    });
  }

  const displayedCounts = useMemo(() => (Object.keys(STATUS_META) as ComparisonStatus[]).reduce(
    (counts, status) => ({
      ...counts,
      [status]: displayedItems.filter((item) => item.status === status).length,
    }),
    {} as Record<ComparisonStatus, number>,
  ), [displayedItems]);

  const visibleItems = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    return displayedItems.filter((item) => (
      (filter === 'ALL' || item.status === filter)
      && (!normalizedKeyword || `${item.jobGroup ?? ''}/${item.jobName ?? ''}`.toLowerCase().includes(normalizedKeyword))
    ));
  }, [displayedItems, filter, keyword]);
  const productionResources = parseResources(selected?.productionFlinkResources);
  const localResources = parseResources(selected?.localFlinkResources);
  const resourcesComparable = selected?.productionExecutionMode === 'k8s-application'
    && selected.localExecutionMode === 'k8s-application';
  const localWorkspaceName = comparison?.localWorkspaceName || '当前工作空间';
  const productionWorkspaceName = comparison?.productionWorkspaceName || '来源工作空间';

  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setSelected(null);
        onOpenChange(nextOpen);
      }}
      title="作业差异对比"
      description="上传原有“导出作业”文件，对比 SQL 草稿、并行度、执行模式、高级 Flink 配置及 K8s Application 作业资源；如需判断工作空间独有作业，请导出完整对比范围。"
      showSubmit={false}
      cancelLabel="关闭"
      size="fullscreen"
      className="h-[90vh]"
      bodyClassName="overflow-hidden p-0"
    >
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(event) => void upload(event.target.files?.[0])} />
      {selected ? (
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex shrink-0 items-center justify-between border-b border-border-subtle bg-slate-50 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <Button size="sm" variant="ghost" onClick={() => setSelected(null)}><ArrowLeft className="h-4 w-4" />返回列表</Button>
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-slate-900">{selected.key}</div>
                <div className="text-xs text-slate-500">
                  {selected.differences.length ? `差异项：${selected.differences.map((item) => DIFFERENCE_LABEL[item]).join('、')}` : '当前比较项没有差异'}
                </div>
              </div>
            </div>
            {detailTab === 'SQL' || detailTab === 'FLINK_CONFIG' ? (
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <input type="checkbox" checked={changesOnly} onChange={(event) => setChangesOnly(event.target.checked)} />
                只显示差异
              </label>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle bg-white px-4 py-2">
            {(['SQL', 'PARALLELISM', 'EXECUTION_MODE', 'FLINK_RESOURCES', 'FLINK_CONFIG'] as DifferenceKind[]).map((tab) => (
              <Button key={tab} size="sm" variant={detailTab === tab ? 'secondary' : 'ghost'} onClick={() => setDetailTab(tab)}>
                {DIFFERENCE_LABEL[tab]}{selected.differences.includes(tab) ? ' · 有差异' : ''}
              </Button>
            ))}
          </div>
          <div className="grid shrink-0 grid-cols-2 border-b border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-slate-300">
            <span>{productionWorkspaceName} · 已保存草稿</span><span className="pl-4">{localWorkspaceName} · 已保存草稿</span>
          </div>
          <div className={`min-h-0 flex-1 ${detailTab === 'SQL' || detailTab === 'FLINK_CONFIG' ? 'bg-slate-950' : 'bg-slate-50 p-8'}`}>
            {detailTab === 'PARALLELISM' || detailTab === 'EXECUTION_MODE' ? (
              <div className="grid h-full grid-cols-2 gap-6">
                <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-white">
                  <div className="text-sm font-semibold text-slate-500">{productionWorkspaceName} · {DIFFERENCE_LABEL[detailTab]}</div>
                  <div className="mt-3 text-4xl font-bold text-slate-900">
                    {detailTab === 'PARALLELISM' ? selected.productionParallelism ?? '-' : executionModeLabel(selected.productionExecutionMode)}
                  </div>
                </div>
                <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-white">
                  <div className="text-sm font-semibold text-slate-500">{localWorkspaceName} · {DIFFERENCE_LABEL[detailTab]}</div>
                  <div className="mt-3 text-4xl font-bold text-slate-900">
                    {detailTab === 'PARALLELISM' ? selected.localParallelism ?? '-' : executionModeLabel(selected.localExecutionMode)}
                  </div>
                </div>
              </div>
            ) : detailTab === 'FLINK_RESOURCES' ? (
              resourcesComparable ? (
                <div className="overflow-hidden rounded-xl border border-border bg-white">
                  <div className="grid grid-cols-[minmax(12rem,1fr)_1fr_1fr] bg-slate-100 px-5 py-3 text-xs font-bold text-slate-600">
                    <span>资源项</span><span>{productionWorkspaceName}</span><span>{localWorkspaceName}</span>
                  </div>
                  {FLINK_RESOURCE_FIELDS.map((field) => (
                    <div key={field.key} className="grid grid-cols-[minmax(12rem,1fr)_1fr_1fr] border-t border-border-subtle px-5 py-4 text-sm">
                      <span className="font-semibold text-slate-700">{field.label}</span>
                      <span className="font-mono text-slate-900">{String(productionResources[field.key] ?? '继承运行时默认')}</span>
                      <span className="font-mono text-slate-900">{String(localResources[field.key] ?? '继承运行时默认')}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex h-full items-center justify-center rounded-xl border border-border bg-white text-sm text-slate-500">
                  Standalone 的 CPU、内存和 Slots 由运行时集群管理，不作为作业草稿差异；仅两侧均为 K8s Application 时比较。
                </div>
              )
            ) : (
              <CodeMergeDiffView
                changesOnly={changesOnly}
                languageKind={detailTab === 'SQL' ? 'sql' : 'json'}
                left={detailTab === 'SQL' ? selected.productionSql ?? '' : selected.productionFlinkConfig ?? '{}'}
                right={detailTab === 'SQL' ? selected.localSql ?? '' : selected.localFlinkConfig ?? '{}'}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="flex h-full min-h-0 flex-col">
          <div className="shrink-0 border-b border-border-subtle bg-slate-50/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900">{comparison?.baseline.baselineName ?? '尚未上传来源基线'}</div>
                <div className="mt-1 text-xs text-slate-500">
                  {comparison ? `${comparison.baseline.sourceFileName ?? '生产导出文件'} · ${comparison.baseline.jobCount ?? 0} 个 SQL 作业 · 上传于 ${formatBackendUtcDateTime(comparison.baseline.createdAt)}` : '请上传从生产环境原有“导出作业”功能获得的 JSON 文件。'}
                </div>
                {comparison && baselines.length > 1 ? (
                  <select
                    aria-label="来源基线历史"
                    className="mt-2 h-8 max-w-sm rounded-md border border-border bg-white px-2 text-xs text-slate-700 outline-none focus:border-primary"
                    value={comparison.baseline.id}
                    onChange={(event) => void selectBaseline(Number(event.target.value))}
                  >
                    {baselines.map((baseline) => (
                      <option key={baseline.id} value={baseline.id}>
                        {baseline.status === 'ACTIVE' ? '当前 · ' : '历史 · '}{baseline.baselineName ?? baseline.sourceFileName ?? `基线 ${baseline.id}`}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
              <div className="flex gap-2">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border bg-white px-3 py-1.5">
                  <span className="text-xs font-bold text-slate-700">忽略差异项</span>
                  {DIFFERENCE_KINDS.map((difference) => (
                    <label key={difference} className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                      <input
                        type="checkbox"
                        checked={ignoredDifferences.has(difference)}
                        onChange={() => toggleIgnoredDifference(difference)}
                      />
                      {DIFFERENCE_LABEL[difference]}
                    </label>
                  ))}
                </div>
                <Button size="sm" variant="ghost" disabled={loading || !comparison} onClick={() => void loadActive()}>
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}刷新对比
                </Button>
                <Button size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
                  {comparison ? '更新来源基线' : '上传来源基线'}
                </Button>
              </div>
            </div>
            {comparison ? (
              <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
                {(Object.keys(STATUS_META) as ComparisonStatus[]).map((status) => (
                  <button key={status} type="button" onClick={() => setFilter(filter === status ? 'ALL' : status)} className={`rounded-lg border px-3 py-2 text-left transition ${STATUS_META[status].className} ${filter === status ? 'ring-2 ring-primary/30' : ''}`}>
                    <div className="text-lg font-bold">{displayedCounts[status]}</div>
                    <div className="text-xs font-semibold">{statusLabel(status, localWorkspaceName, productionWorkspaceName)}</div>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {loading ? (
            <div className="flex flex-1 items-center justify-center text-sm text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" />正在读取来源基线…</div>
          ) : comparison ? (
            <div className="flex min-h-0 flex-1 flex-col p-4">
              <div className="mb-3 flex items-center gap-2">
                <input className="h-9 w-full max-w-sm rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-primary" placeholder="搜索作业名称或目录" value={keyword} onChange={(event) => setKeyword(event.target.value)} />
                {filter !== 'ALL' ? <Button size="sm" variant="ghost" onClick={() => setFilter('ALL')}>清除筛选</Button> : null}
              </div>
              <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">作业</th><th className="px-4 py-3">目录</th><th className="px-4 py-3">结论</th><th className="px-4 py-3">差异内容</th><th className="px-4 py-3 text-right">操作</th></tr></thead>
                  <tbody>
                    {visibleItems.map((item) => <tr key={`${item.status}:${item.key}`} className="border-t border-border-subtle"><td className="px-4 py-3 font-semibold text-slate-800">{item.jobName || '-'}</td><td className="px-4 py-3 text-slate-500">{item.jobGroup || '根目录'}</td><td className="px-4 py-3"><span className={`inline-flex rounded-md border px-2 py-1 text-xs font-semibold ${STATUS_META[item.status].className}`}>{statusLabel(item.status, localWorkspaceName, productionWorkspaceName)}</span></td><td className="px-4 py-3"><div className="flex flex-wrap gap-1">{item.differences.length ? item.differences.map((difference) => <span key={difference} className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">{DIFFERENCE_LABEL[difference]}</span>) : <span className="text-xs text-slate-400">—</span>}</div></td><td className="px-4 py-3 text-right"><Button size="sm" variant="ghost" onClick={() => { setDetailTab(item.differences[0] ?? 'SQL'); setSelected(item); }}><GitCompare className="h-4 w-4" />{item.status === 'IDENTICAL' ? '查看内容' : '查看差异'}</Button></td></tr>)}
                    {!visibleItems.length ? <tr><td colSpan={5} className="px-4 py-12 text-center text-sm text-slate-400">当前筛选没有作业</td></tr> : null}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <FileUp className="h-10 w-10 text-slate-300" />
              <div className="mt-3 text-sm font-bold text-slate-800">上传一次，长期保留</div>
              <p className="mt-2 max-w-md text-xs leading-5 text-slate-500">请在来源工作空间使用原有“导出作业”，再到当前工作空间上传。同一份文件既可用于上线导入，也可用于作业配置对比；这里不会执行导入。</p>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
