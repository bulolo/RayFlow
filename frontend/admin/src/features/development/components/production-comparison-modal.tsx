'use client';

import Link from 'next/link';
import { ArrowLeft, GitCompare, Loader2, RefreshCw, Settings2, Unplug } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from '@/lib/toast';
import {
  compareConfiguredFlinkJobSource,
  importFlinkJobSource,
  getFlinkJobComparisonSource,
  type JobSourceNamesRequest,
  type ComparisonItem as GeneratedComparisonItem,
  type FlinkJobComparisonResponse,
  type FlinkJobComparisonSourceResponse,
} from '@/shared/api';
import { ColumnFilterHeader, type ColumnFilterOption } from '@/components/data-display/table-column-controls';
import { Button, Modal, Select, Tooltip } from '@/components/ui';
import { CodeMergeDiffView } from '@/features/development/components/code-merge-diff-view';
import { getErrorMessage } from '@/lib/error-message';
import { useWorkspacePermissions, hasWorkspacePermission } from '@/shared/auth/workspace-permissions';

type ComparisonStatus = 'CHANGED' | 'TEST_ONLY' | 'PROD_ONLY' | 'IDENTICAL';
type DifferenceKind = 'SHELL' | 'JOB_CONFIG' | 'JOB_TYPE' | 'SQL' | 'JAR' | 'PARALLELISM' | 'RUNTIME_MODE' | 'EXECUTION_MODE' | 'FLINK_RESOURCES' | 'FLINK_CONFIG';
type ComparisonItem = Omit<GeneratedComparisonItem, 'key' | 'status' | 'differences'> & {
  key: string;
  status: ComparisonStatus;
  differences: DifferenceKind[];
};
type Comparison = {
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
  JOB_TYPE: '作业类型',
  SHELL: 'Shell 脚本',
  JOB_CONFIG: '作业配置',
  SQL: 'SQL',
  JAR: 'JAR 配置',
  PARALLELISM: '并行度',
  RUNTIME_MODE: '运行模式',
  EXECUTION_MODE: '执行模式',
  FLINK_RESOURCES: 'Flink 运行资源',
  FLINK_CONFIG: '高级 Flink 配置',
};
const DIFFERENCE_KINDS = Object.keys(DIFFERENCE_LABEL) as DifferenceKind[];
type JobTypeFilter = 'all' | 'SQL' | 'JAR' | 'SHELL' | 'STARROCKS_SQL';
const JOB_TYPE_FILTER_OPTIONS: Array<ColumnFilterOption<JobTypeFilter>> = [
  { key: 'all', label: '全部类型' },
  { key: 'SQL', label: 'Flink SQL' },
  { key: 'JAR', label: 'Flink JAR' },
  { key: 'SHELL', label: 'Shell' },
  { key: 'STARROCKS_SQL', label: 'StarRocks SQL' },
];
type DifferenceFilter = DifferenceKind | 'all';
const DIFFERENCE_FILTER_OPTIONS: Array<ColumnFilterOption<DifferenceFilter>> = [
  { key: 'all', label: '全部' },
  ...DIFFERENCE_KINDS.map((difference) => ({ key: difference, label: DIFFERENCE_LABEL[difference] })),
];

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
  if (value === 'k8s-application') return 'Kubernetes Application';
  if (value === 'k8s-session') return 'Kubernetes Session';
  if (value === 'standalone') return 'Standalone';
  return value || '未记录';
}

function runtimeModeLabel(value?: string) {
  if (value?.toUpperCase() === 'BATCH') return '批处理';
  if (value?.toUpperCase() === 'STREAMING') return '流处理';
  return value || '未记录';
}

function statusLabel(status: ComparisonStatus, localWorkspaceName: string, productionWorkspaceName: string) {
  if (status === 'TEST_ONLY') return `仅当前「${localWorkspaceName}」`;
  if (status === 'PROD_ONLY') return `仅来源「${productionWorkspaceName}」`;
  if (status === 'CHANGED') return '有差异';
  return '完全一致';
}

function initialDetailTab(item: ComparisonItem): DifferenceKind {
  if (item.differences.length) return item.differences[0];
  const type = item.localJobType || item.productionJobType;
  return type === 'SHELL' ? 'SHELL' : type === 'JAR' ? 'JAR' : 'SQL';
}

function normalizeComparison(data: FlinkJobComparisonResponse): Comparison {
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
    localWorkspaceName: data.localWorkspaceName,
    productionWorkspaceName: data.productionWorkspaceName,
    items,
  };
}

export function ProductionComparisonModal({ open, onOpenChange, syncMode = false }: { open: boolean; onOpenChange: (open: boolean) => void; syncMode?: boolean }) {
  const workspacePermissions = useWorkspacePermissions();
  const canTransferJobs = hasWorkspacePermission(workspacePermissions.data, 'flink-job:transfer');
  const canManagePlugin = hasWorkspacePermission(workspacePermissions.data, 'plugin:manage');
  const pluginConfigHref = canManagePlugin
    ? `/config-center?tab=plugins&configure=${syncMode ? 'rayflow-migration' : 'job-difference-comparison'}#${syncMode ? 'rayflow-migration' : 'job-difference-comparison'}`
    : '/config-center?tab=plugins#job-difference-comparison';
  const [loading, setLoading] = useState(false);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [existingJobStrategy, setExistingJobStrategy] = useState<NonNullable<JobSourceNamesRequest['existingJobStrategy']>>('SQL_ONLY');
  const [importingJob, setImportingJob] = useState<string | null>(null);
  const [source, setSource] = useState<FlinkJobComparisonSourceResponse | null>(null);
  const [selected, setSelected] = useState<ComparisonItem | null>(null);
  const [filter, setFilter] = useState<ComparisonStatus | 'ALL'>('ALL');
  const [typeFilter, setTypeFilter] = useState<JobTypeFilter>('all');
  const [differenceFilter, setDifferenceFilter] = useState<DifferenceFilter>('all');
  const [keyword, setKeyword] = useState('');
  const [changesOnly, setChangesOnly] = useState(false);
  const [detailTab, setDetailTab] = useState<DifferenceKind>('SQL');
  const [ignoredDifferences, setIgnoredDifferences] = useState<Set<DifferenceKind>>(() => new Set());

  async function loadActive() {
    setLoading(true);
    setComparison(null);
    try {
      const configuredSource = await getFlinkJobComparisonSource();
      setSource(configuredSource ?? null);
      if (configuredSource) {
        setComparison(normalizeComparison(await compareConfiguredFlinkJobSource()));
      }
    } catch (error) {
      toast.error(getErrorMessage(error, '读取差异来源失败'));
    } finally {
      setLoading(false);
    }
  }

  async function importSourceJob(item: ComparisonItem) {
    if (!item.jobName) return;
    setImportingJob(item.jobName);
    try {
      const result = await importFlinkJobSource({ jobNames: [item.jobName], existingJobStrategy });
      const warning = result.warnings?.length ? `；${result.warnings.join('；')}` : '';
      toast.success(`已同步作业「${item.jobName}」`, { description: `处理 ${result.importedCount ?? 1} 个作业${warning}` });
      await loadActive();
    } catch (error) {
      toast.error(getErrorMessage(error, '同步来源作业失败'));
    } finally {
      setImportingJob(null);
    }
  }

  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(() => void loadActive(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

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
  const workspaceTotals = useMemo(() => displayedItems.reduce((totals, item) => ({
    current: totals.current + (item.status === 'PROD_ONLY' ? 0 : 1),
    source: totals.source + (item.status === 'TEST_ONLY' ? 0 : 1),
  }), { current: 0, source: 0 }), [displayedItems]);

  const visibleItems = useMemo(() => {
    const normalizedKeyword = keyword.trim().toLowerCase();
    return displayedItems.filter((item) => (
      (filter === 'ALL' || item.status === filter)
      && (typeFilter === 'all' || item.localJobType === typeFilter || item.productionJobType === typeFilter)
      && (differenceFilter === 'all' || item.differences.includes(differenceFilter))
      && (!normalizedKeyword || `${item.jobGroup ?? ''}/${item.jobName ?? ''}`.toLowerCase().includes(normalizedKeyword))
    ));
  }, [differenceFilter, displayedItems, filter, keyword, typeFilter]);
  const productionResources = parseResources(selected?.productionFlinkResources);
  const localResources = parseResources(selected?.localFlinkResources);
  const resourcesComparable = selected?.productionExecutionMode === 'k8s-application'
    && selected.localExecutionMode === 'k8s-application';
  const localWorkspaceName = comparison?.localWorkspaceName || '当前工作空间';
  const productionWorkspaceName = comparison?.productionWorkspaceName || '来源工作空间';
  const selectedJobTypes = new Set([selected?.localJobType, selected?.productionJobType].filter(Boolean));
  const detailTabs: DifferenceKind[] = [
    ...(selectedJobTypes.size > 1 ? ['JOB_TYPE' as const] : []),
    ...(selectedJobTypes.has('SQL') || selectedJobTypes.has('STARROCKS_SQL') ? ['SQL' as const] : []),
    ...(selectedJobTypes.has('SHELL') ? ['SHELL' as const] : []),
    ...(selectedJobTypes.has('SHELL') || selectedJobTypes.has('STARROCKS_SQL') ? ['JOB_CONFIG' as const] : []),
    ...(selectedJobTypes.has('JAR') ? ['JAR' as const] : []),
    ...(selectedJobTypes.has('SQL') || selectedJobTypes.has('JAR') ? [
      'PARALLELISM', 'RUNTIME_MODE', 'EXECUTION_MODE', 'FLINK_RESOURCES', 'FLINK_CONFIG',
    ] as DifferenceKind[] : []),
  ];
  const codeDetail = ['SQL', 'SHELL', 'JAR', 'JOB_CONFIG', 'FLINK_CONFIG'].includes(detailTab);

  return <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setSelected(null);
        }
        onOpenChange(nextOpen);
      }}
      title={syncMode ? 'RayFlow 作业迁移' : '作业差异对比'}
      description={syncMode ? '来源作业不存在时新建；已存在时按所选方式更新草稿，发布版本后上线。' : '读取插件中已配置的来源开放 API，实时对比当前工作空间与来源的最新作业配置。'}
      size="fullscreen"
      className="h-[94vh]"
      showFooter={false}
      bodyClassName="overflow-hidden p-0"
    >
      {selected ? (
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-slate-50 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <Button className="h-8 w-8 shrink-0 rounded-full p-0" size="icon" variant="ghost" title="返回作业列表" onClick={() => setSelected(null)}><ArrowLeft className="h-4 w-4" /></Button>
              <div className="h-8 w-px shrink-0 bg-slate-200" />
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="truncate text-sm font-bold text-slate-900">{selected.jobName || '未命名作业'}</div>
                  <span className="shrink-0 rounded bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">{selected.localJobType ?? selected.productionJobType ?? '未知类型'}</span>
                </div>
                <div className="mt-0.5 truncate text-xs text-slate-500">
                  {selected.jobGroup || '根目录'} · {selected.differences.length ? `差异项：${selected.differences.map((item) => DIFFERENCE_LABEL[item]).join('、')}` : '当前比较项没有差异'}
                </div>
              </div>
            </div>
            {codeDetail ? (
              <label className="flex shrink-0 items-center gap-2 px-2 text-xs font-semibold text-slate-600">
                <input type="checkbox" checked={changesOnly} onChange={(event) => setChangesOnly(event.target.checked)} />
                只显示差异
              </label>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle bg-white px-4 py-2">
            {detailTabs.map((tab) => (
              <Button key={tab} size="sm" variant={detailTab === tab ? 'secondary' : 'ghost'} onClick={() => setDetailTab(tab)}>
                {DIFFERENCE_LABEL[tab]}
                {selected.differences.includes(tab) ? (
                  <Tooltip asChild content="此项有差异">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-rose-500 ring-2 ring-rose-100">
                      <span className="sr-only">有差异</span>
                    </span>
                  </Tooltip>
                ) : null}
              </Button>
            ))}
          </div>
          <div className="grid shrink-0 grid-cols-2 border-b border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-slate-300">
            <span>{productionWorkspaceName} · 已保存草稿</span><span className="pl-4">{localWorkspaceName} · 已保存草稿</span>
          </div>
          <div className={`min-h-0 flex-1 ${codeDetail ? 'bg-slate-950' : 'bg-slate-50 p-8'}`}>
            {detailTab === 'JOB_TYPE' || detailTab === 'PARALLELISM' || detailTab === 'RUNTIME_MODE' || detailTab === 'EXECUTION_MODE' ? (
              <div className="grid h-full grid-cols-2 gap-6">
                <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-white">
                  <div className="text-sm font-semibold text-slate-500">{productionWorkspaceName} · {DIFFERENCE_LABEL[detailTab]}</div>
                  <div className="mt-3 text-4xl font-bold text-slate-900">
                    {detailTab === 'JOB_TYPE' ? selected.productionJobType ?? '-'
                      : detailTab === 'PARALLELISM' ? selected.productionParallelism ?? '-'
                        : detailTab === 'RUNTIME_MODE' ? runtimeModeLabel(selected.productionRuntimeMode)
                        : executionModeLabel(selected.productionExecutionMode)}
                  </div>
                </div>
                <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-white">
                  <div className="text-sm font-semibold text-slate-500">{localWorkspaceName} · {DIFFERENCE_LABEL[detailTab]}</div>
                  <div className="mt-3 text-4xl font-bold text-slate-900">
                    {detailTab === 'JOB_TYPE' ? selected.localJobType ?? '-'
                      : detailTab === 'PARALLELISM' ? selected.localParallelism ?? '-'
                        : detailTab === 'RUNTIME_MODE' ? runtimeModeLabel(selected.localRuntimeMode)
                        : executionModeLabel(selected.localExecutionMode)}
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
                languageKind={detailTab === 'SQL' ? 'sql' : detailTab === 'SHELL' ? 'shell' : 'json'}
                left={detailTab === 'JOB_CONFIG' ? selected.productionJobConfig ?? '{}' : detailTab === 'SQL' || detailTab === 'SHELL' ? selected.productionSql ?? '' : detailTab === 'JAR' ? selected.productionJarConfig ?? '{}' : selected.productionFlinkConfig ?? '{}'}
                right={detailTab === 'JOB_CONFIG' ? selected.localJobConfig ?? '{}' : detailTab === 'SQL' || detailTab === 'SHELL' ? selected.localSql ?? '' : detailTab === 'JAR' ? selected.localJarConfig ?? '{}' : selected.localFlinkConfig ?? '{}'}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="flex h-full min-h-0 flex-col">
          <div className="shrink-0 border-b border-border-subtle bg-slate-50/80 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-900">{source ? `${source.sourceName || '来源环境'} · ${comparison ? '连接正常' : '已配置'}` : '尚未配置来源'}</div>
                <div className="mt-1 text-xs text-slate-500">
                  {source ? `${source.baseUrl} · 工作空间 ${source.workspaceName || source.workspaceSlug || '-'}${source.workspaceName && source.workspaceSlug ? `（${source.workspaceSlug}）` : ''} · 刷新时实时读取` : '请先在配置中心的插件配置中设置来源开放接口。'}
                </div>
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
                {syncMode ? <Select
                  className="w-64"
                  value={existingJobStrategy}
                  disabled={Boolean(importingJob)}
                  onValueChange={(value) => setExistingJobStrategy(value as NonNullable<JobSourceNamesRequest['existingJobStrategy']>)}
                  options={[
                    { value: 'SQL_ONLY', label: '已有作业：仅更新 SQL' },
                    { value: 'OVERWRITE', label: '已有作业：覆盖 SQL 与配置' },
                  ]}
                /> : null}
                <Button size="sm" variant="ghost" disabled={loading || !source} onClick={() => void loadActive()}>
                  {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}刷新对比
                </Button>
                <Button asChild size="sm" variant="secondary"><Link href={pluginConfigHref}><Settings2 className="h-4 w-4" />{canManagePlugin ? (source ? '修改配置' : '去配置') : '查看插件'}</Link></Button>
              </div>
            </div>
            {comparison ? (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                <div className="mr-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span className="font-semibold text-slate-700">作业总数</span>
                  <span>当前「{localWorkspaceName}」 <strong className="text-sm text-slate-900">{workspaceTotals.current}</strong> 个</span>
                  <span>来源「{productionWorkspaceName}」 <strong className="text-sm text-slate-900">{workspaceTotals.source}</strong> 个</span>
                </div>
                {(Object.keys(STATUS_META) as ComparisonStatus[]).map((status) => (
                  <button key={status} type="button" onClick={() => setFilter(filter === status ? 'ALL' : status)} className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-semibold transition ${STATUS_META[status].className} ${filter === status ? 'ring-2 ring-primary/30' : ''}`}>
                    <span>{statusLabel(status, localWorkspaceName, productionWorkspaceName)}</span>
                    <strong className="text-sm">{displayedCounts[status]}</strong>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {loading ? (
            <div className="flex flex-1 items-center justify-center text-sm text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" />正在读取来源作业…</div>
          ) : comparison ? (
            <div className="flex min-h-0 flex-1 flex-col p-3">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <div className="mr-auto min-w-0">
                  <div className="text-sm font-bold text-slate-800">全部对比作业</div>
                  <div className="text-xs text-slate-500">当前与来源作业的合并列表；同目录、同名称的作业合并为一行 · 显示 {visibleItems.length}/{displayedItems.length}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-slate-600">作业类型</span>
                  <Select
                    aria-label="作业类型"
                    className="w-44"
                    value={typeFilter}
                    onValueChange={(value) => setTypeFilter(value as JobTypeFilter)}
                    options={JOB_TYPE_FILTER_OPTIONS.map((option) => ({ value: option.key, label: option.label }))}
                  />
                </div>
                <input className="h-9 w-full max-w-sm rounded-lg border border-border bg-white px-3 text-sm outline-none focus:border-primary" placeholder="搜索作业名称或目录" value={keyword} onChange={(event) => setKeyword(event.target.value)} />
                {filter !== 'ALL' || differenceFilter !== 'all' || typeFilter !== 'all' ? (
                  <Button size="sm" variant="ghost" onClick={() => { setFilter('ALL'); setDifferenceFilter('all'); setTypeFilter('all'); }}>清除筛选</Button>
                ) : null}
              </div>
              <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-white">
                <table className="w-full border-collapse text-left text-sm">
                  <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500"><tr><th className="px-4 py-3">作业</th><th className="px-4 py-3">类型</th><th className="px-4 py-3">目录</th><th className="px-4 py-3">结论</th><th className="px-3 py-2"><ColumnFilterHeader label="差异内容" activeValue={differenceFilter} options={DIFFERENCE_FILTER_OPTIONS} onChange={setDifferenceFilter} /></th><th className="px-4 py-3 text-right">操作</th></tr></thead>
                  <tbody>
                    {visibleItems.map((item) => <tr key={`${item.status}:${item.key}`} className="border-t border-border-subtle"><td className="px-4 py-2.5 font-semibold text-slate-800">{item.jobName || '-'}</td><td className="px-4 py-2.5 text-slate-500">{item.localJobType ?? item.productionJobType ?? '-'}</td><td className="px-4 py-2.5 text-slate-500">{item.jobGroup || '根目录'}</td><td className="px-4 py-2.5"><span className={`inline-flex rounded-md border px-2 py-1 text-xs font-semibold ${STATUS_META[item.status].className}`}>{statusLabel(item.status, localWorkspaceName, productionWorkspaceName)}</span></td><td className="px-4 py-2.5"><div className="flex flex-wrap gap-1">{item.differences.length ? item.differences.map((difference) => <span key={difference} className="rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600">{DIFFERENCE_LABEL[difference]}</span>) : <span className="text-xs text-slate-400">—</span>}</div></td><td className="px-4 py-2.5 text-right"><Button size="sm" variant="ghost" onClick={() => { setDetailTab(initialDetailTab(item)); setSelected(item); }}><GitCompare className="h-4 w-4" />{item.status === 'IDENTICAL' ? '查看内容' : '查看差异'}</Button>{syncMode && canTransferJobs && item.productionJobType && ['SQL', 'JAR'].includes(item.productionJobType) && item.status !== 'IDENTICAL' ? <Button size="sm" variant="ghost" disabled={importingJob === item.jobName} onClick={() => void importSourceJob(item)}>{importingJob === item.jobName ? <Loader2 className="h-4 w-4 animate-spin" /> : null}同步</Button> : null}</td></tr>)}
                    {!visibleItems.length ? <tr><td colSpan={6} className="px-4 py-12 text-center text-sm text-slate-400">当前筛选没有作业</td></tr> : null}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <Unplug className="h-10 w-10 text-slate-300" />
              <div className="mt-3 text-sm font-bold text-slate-800">{source ? '来源接口暂不可用' : '尚未配置来源接口'}</div>
              <p className="mt-2 max-w-md text-xs leading-5 text-slate-500">{source ? '请检查来源服务、工作空间开放 API 状态和访问密钥，或前往插件配置修改来源。' : canManagePlugin ? '请先在配置中心的插件配置中设置来源服务地址和开放 API 密钥；工作空间会自动识别。' : '当前工作空间尚未配置来源接口，请联系工作空间管理员完成插件配置。'}</p>
              <Button asChild className="mt-4" size="sm" variant="secondary"><Link href={pluginConfigHref}><Settings2 className="h-4 w-4" />{canManagePlugin ? (source ? '修改插件配置' : '去配置插件') : '查看插件'}</Link></Button>
            </div>
          )}
        </div>
      )}
  </Modal>;
}
