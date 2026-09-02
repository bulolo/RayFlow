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
type DifferenceKind = 'SQL' | 'PARALLELISM' | 'FLINK_CONFIG';
type Baseline = FlinkJobBaselineResponse & { id: number };
type ComparisonItem = Omit<GeneratedComparisonItem, 'key' | 'status' | 'differences'> & {
  key: string;
  status: ComparisonStatus;
  differences: DifferenceKind[];
};
type Comparison = {
  baseline: Baseline;
  counts: Record<ComparisonStatus, number>;
  items: ComparisonItem[];
};

const STATUS_META: Record<ComparisonStatus, { label: string; className: string }> = {
  CHANGED: { label: '内容有差异', className: 'border-amber-200 bg-amber-50 text-amber-800' },
  TEST_ONLY: { label: '测试独有', className: 'border-blue-200 bg-blue-50 text-blue-800' },
  PROD_ONLY: { label: '生产独有', className: 'border-violet-200 bg-violet-50 text-violet-800' },
  IDENTICAL: { label: '完全一致', className: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
};

const DIFFERENCE_LABEL: Record<DifferenceKind, string> = {
  SQL: 'SQL',
  PARALLELISM: '并行度',
  FLINK_CONFIG: '高级 Flink 配置',
};

function normalizeComparison(data: FlinkJobComparisonResponse): Comparison {
  if (!data.baseline?.id) throw new Error('生产基线对比结果缺少基线信息');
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
    counts: {
      CHANGED: data.counts?.CHANGED ?? 0,
      TEST_ONLY: data.counts?.TEST_ONLY ?? 0,
      PROD_ONLY: data.counts?.PROD_ONLY ?? 0,
      IDENTICAL: data.counts?.IDENTICAL ?? 0,
    },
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
  const [detailTab, setDetailTab] = useState<'SQL' | 'FLINK_CONFIG'>('SQL');
  const [ignoreFlinkConfig, setIgnoreFlinkConfig] = useState(false);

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
      toast.error(getErrorMessage(error, '读取生产基线失败'));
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
        baselineName: `生产草稿 ${now.toLocaleString('zh-CN', { hour12: false })}`,
        sourceFileName: file.name,
        document,
      });
      if (!baseline.id) throw new Error('生产基线保存成功但未返回 ID');
      const [result, history] = await Promise.all([
        compareFlinkJobBaseline(baseline.id),
        listFlinkJobBaselines(),
      ]);
      setComparison(normalizeComparison(result));
      setBaselines(history.filter((item): item is Baseline => Boolean(item.id)));
      setFilter('ALL');
      setSelected(null);
      toast.success('生产草稿基线已保存并完成对比');
    } catch (error) {
      toast.error(getErrorMessage(error, '生产基线上传失败'));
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
      toast.error(getErrorMessage(error, '读取历史生产基线失败'));
    } finally {
      setLoading(false);
    }
  }

  const displayedItems = useMemo(() => (comparison?.items ?? []).map((item) => {
    if (!ignoreFlinkConfig || item.status !== 'CHANGED') return item;
    const differences = item.differences.filter((difference) => difference !== 'FLINK_CONFIG');
    return { ...item, differences, status: differences.length ? 'CHANGED' as const : 'IDENTICAL' as const };
  }), [comparison?.items, ignoreFlinkConfig]);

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

  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setSelected(null);
        onOpenChange(nextOpen);
      }}
      title="生产草稿对比"
      description="上传原有“导出作业”文件，只读取其中的 SQL 草稿并保存为只读基线；如需判断环境独有作业，请在生产环境导出完整对比范围。"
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
                <div className={`text-xs ${selected.differences.includes('PARALLELISM') ? 'font-semibold text-amber-700' : 'text-slate-500'}`}>
                  并行度：生产 {selected.productionParallelism ?? '-'} · 测试 {selected.localParallelism ?? '-'}
                </div>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <input type="checkbox" checked={changesOnly} onChange={(event) => setChangesOnly(event.target.checked)} />
              只显示差异
            </label>
          </div>
          <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle bg-white px-4 py-2">
            {([
              { label: 'SQL', value: 'SQL' as const },
              { label: '高级 Flink 配置', value: 'FLINK_CONFIG' as const },
            ]).map((tab) => (
              <Button key={tab.value} size="sm" variant={detailTab === tab.value ? 'secondary' : 'ghost'} onClick={() => setDetailTab(tab.value)}>
                {tab.label}{selected.differences.includes(tab.value) ? ' · 有差异' : ''}
              </Button>
            ))}
          </div>
          <div className="grid shrink-0 grid-cols-2 border-b border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-slate-300">
            <span>生产已保存草稿</span><span className="pl-4">测试已保存草稿</span>
          </div>
          <div className="min-h-0 flex-1 bg-slate-950">
            <CodeMergeDiffView
              changesOnly={changesOnly}
              languageKind={detailTab === 'SQL' ? 'sql' : 'json'}
              left={detailTab === 'SQL' ? selected.productionSql ?? '' : selected.productionFlinkConfig ?? '{}'}
              right={detailTab === 'SQL' ? selected.localSql ?? '' : selected.localFlinkConfig ?? '{}'}
            />
          </div>
        </div>
      ) : (
        <div className="flex h-full min-h-0 flex-col">
          <div className="shrink-0 border-b border-border-subtle bg-slate-50/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900">{comparison?.baseline.baselineName ?? '尚未上传生产基线'}</div>
                <div className="mt-1 text-xs text-slate-500">
                  {comparison ? `${comparison.baseline.sourceFileName ?? '生产导出文件'} · ${comparison.baseline.jobCount ?? 0} 个 SQL 作业 · 上传于 ${formatBackendUtcDateTime(comparison.baseline.createdAt)}` : '请上传从生产环境原有“导出作业”功能获得的 JSON 文件。'}
                </div>
                {comparison && baselines.length > 1 ? (
                  <select
                    aria-label="生产基线历史"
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
                <label className="flex items-center gap-2 px-2 text-xs font-semibold text-slate-600">
                  <input type="checkbox" checked={ignoreFlinkConfig} onChange={(event) => setIgnoreFlinkConfig(event.target.checked)} />
                  忽略高级 Flink 配置
                </label>
                <Button size="sm" variant="ghost" disabled={loading || !comparison} onClick={() => void loadActive()}>
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}刷新对比
                </Button>
                <Button size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}
                  {comparison ? '更新生产基线' : '上传生产基线'}
                </Button>
              </div>
            </div>
            {comparison ? (
              <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
                {(Object.keys(STATUS_META) as ComparisonStatus[]).map((status) => (
                  <button key={status} type="button" onClick={() => setFilter(filter === status ? 'ALL' : status)} className={`rounded-lg border px-3 py-2 text-left transition ${STATUS_META[status].className} ${filter === status ? 'ring-2 ring-primary/30' : ''}`}>
                    <div className="text-lg font-bold">{displayedCounts[status]}</div>
                    <div className="text-xs font-semibold">{STATUS_META[status].label}</div>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {loading ? (
            <div className="flex flex-1 items-center justify-center text-sm text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" />正在读取生产基线…</div>
          ) : comparison ? (
            <div className="flex min-h-0 flex-1 flex-col p-4">
              <div className="mb-3 flex items-center gap-2">
                <input className="h-9 w-full max-w-sm rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-primary" placeholder="搜索作业名称或目录" value={keyword} onChange={(event) => setKeyword(event.target.value)} />
                {filter !== 'ALL' ? <Button size="sm" variant="ghost" onClick={() => setFilter('ALL')}>清除筛选</Button> : null}
              </div>
              <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">作业</th><th className="px-4 py-3">目录</th><th className="px-4 py-3">对比结果</th><th className="px-4 py-3 text-right">操作</th></tr></thead>
                  <tbody>
                    {visibleItems.map((item) => <tr key={`${item.status}:${item.key}`} className="border-t border-border-subtle"><td className="px-4 py-3 font-semibold text-slate-800">{item.jobName || '-'}</td><td className="px-4 py-3 text-slate-500">{item.jobGroup || '根目录'}</td><td className="px-4 py-3"><div className="flex flex-wrap items-center gap-1"><span className={`inline-flex rounded-md border px-2 py-1 text-xs font-semibold ${STATUS_META[item.status].className}`}>{STATUS_META[item.status].label}</span>{item.differences.map((difference) => <span key={difference} className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">{DIFFERENCE_LABEL[difference]}</span>)}</div></td><td className="px-4 py-3 text-right"><Button size="sm" variant="ghost" onClick={() => { setDetailTab(item.differences.includes('FLINK_CONFIG') && !item.differences.includes('SQL') ? 'FLINK_CONFIG' : 'SQL'); setSelected(item); }}><GitCompare className="h-4 w-4" />查看差异</Button></td></tr>)}
                    {!visibleItems.length ? <tr><td colSpan={4} className="px-4 py-12 text-center text-sm text-slate-400">当前筛选没有作业</td></tr> : null}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <FileUp className="h-10 w-10 text-slate-300" />
              <div className="mt-3 text-sm font-bold text-slate-800">上传一次，长期保留</div>
              <p className="mt-2 max-w-md text-xs leading-5 text-slate-500">请在生产环境使用原有“导出作业”，再到测试环境上传。同一份文件既可用于上线导入，也可用于 SQL 对比；这里不会执行导入。</p>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
