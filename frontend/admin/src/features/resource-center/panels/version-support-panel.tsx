'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Copy, Info, Layers, RefreshCw, Terminal } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Badge, Button } from '@/components/ui';
import { fetchFlinkVersionSupport } from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { ResourcePanelSkeleton } from '../components/resource-panel-skeleton';

const commands = [
  { command: 'make setup-flink-paimon', title: '下载并准备依赖', detail: '下载、检查并准备依赖；可能清理旧包、更新 backend/.env。' },
  { command: 'make verify-flink-libs', title: '补齐缺失依赖', detail: '检查并补齐 JAR；不改配置、不清理旧包。' },
  { command: 'make verify-flink-paimon-matrix', title: '排查下载问题', detail: '临时目录重下并检查 JAR；不验证运行兼容性。' },
  { command: 'make prepare-flink-runtime', title: '整理本地依赖', detail: '补齐并清理旧包；不改配置、不同步外部集群。' },
];

async function copyCommand(command: string) {
  try {
    await navigator.clipboard.writeText(command);
    toast.success('命令已复制');
  } catch {
    toast.error('复制失败，请手动选择命令复制');
  }
}

function CommandRow({ item }: { item: (typeof commands)[number] }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
      <div className="min-w-0">
        <h4 className="text-sm font-medium text-slate-800">{item.title}</h4>
        <p className="mt-1 text-xs leading-5 text-slate-500">{item.detail}</p>
      </div>
      <div className="flex min-w-0 max-w-full items-center gap-2 rounded-md bg-slate-50 px-3 py-1">
        <code className="min-w-0 break-all text-xs text-slate-700">{item.command}</code>
        <Button variant="ghost" size="sm" className="shrink-0" aria-label={`复制 ${item.command}`} onClick={() => void copyCommand(item.command)}><Copy className="h-3.5 w-3.5" />复制</Button>
      </div>
    </div>
  );
}

export function VersionSupportPanel({ embedded = false, onNavigate }: { embedded?: boolean; onNavigate?: () => void } = {}) {
  const [showPlanned, setShowPlanned] = useState(false);
  const query = useQuery({
    queryKey: ['flink-version-support'],
    queryFn: ({ signal }) => fetchFlinkVersionSupport(signal),
    staleTime: 60_000,
  });
  if (query.isPending) return <ResourcePanelSkeleton />;
  if (query.isError) return (
    <div role="alert" className="rounded-xl border border-border bg-slate-50 p-6">
      <h2 className="font-semibold text-foreground">版本清单加载失败</h2>
      <p className="mt-2 text-sm text-muted-foreground">{getErrorMessage(query.error, '无法读取版本清单')}</p>
      <Button className="mt-4" variant="secondary" onClick={() => void query.refetch()} disabled={query.isFetching}>重新加载</Button>
    </div>
  );
  const data = query.data;
  const planned = data.plannedVersions?.[0];
  const selected = showPlanned && planned ? planned : data;
  const plannedActive = showPlanned && Boolean(planned);
  return (
    <div className="space-y-6">
      <div className={`flex flex-wrap items-start gap-3 ${embedded ? 'justify-end' : 'justify-between'}`}>
        {!embedded ? <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground"><Layers className="h-5 w-5 text-primary" />版本支持</h2>
          <p className="mt-1 text-sm text-muted-foreground">查看各 Flink 版本的组件支持情况。</p>
        </div> : null}
        <Button variant="secondary" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>
          <RefreshCw className={`h-4 w-4 ${query.isFetching ? 'animate-spin' : ''}`} />刷新清单
        </Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <button type="button" aria-label={`查看 Flink ${data.flinkLine}.x 配套清单`} aria-pressed={!plannedActive} onClick={() => setShowPlanned(false)} className={`rounded-xl border p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${!plannedActive ? 'border-blue-300 bg-blue-50/60 ring-1 ring-blue-200' : 'border-border bg-slate-50/70 hover:border-blue-200 hover:bg-blue-50/30'}`}>
          <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium text-slate-600">当前版本线</span><Badge tone="info">当前配置</Badge></div>
          <h3 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">Flink {data.flinkLine}.x</h3>
          <p className="mt-2 text-sm leading-6 text-slate-600">当前基线 {data.flinkVersion}。</p>
          <span className="mt-4 inline-block text-sm font-medium text-primary">{!plannedActive ? '正在查看配套清单' : '查看配套清单 →'}</span>
        </button>
        <button type="button" aria-label={`查看 Flink ${planned?.flinkLine ?? '2.3'}.x 配套清单`} aria-pressed={plannedActive} disabled={!planned} onClick={() => setShowPlanned(true)} className={`rounded-xl border p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60 ${plannedActive ? 'border-blue-300 bg-blue-50/60 ring-1 ring-blue-200' : 'border-border bg-slate-50/70 hover:border-blue-200 hover:bg-blue-50/30'}`}>
          <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium text-slate-600">双版本扩展计划</span><Badge tone="warning">规划中 · 未验收</Badge></div>
          <h3 className="mt-3 text-2xl font-bold tracking-tight text-slate-900">Flink {planned?.flinkLine ?? '2.3'}.x</h3>
          <p className="mt-2 text-sm leading-6 text-slate-600">适配目标 {planned?.flinkVersion ?? '2.3.0'}。</p>
          <span className="mt-4 inline-block text-sm font-medium text-primary">{plannedActive ? '正在查看配套清单' : '查看配套清单 →'}</span>
          {!planned ? <p className="mt-2 text-xs text-slate-500">后端尚未提供规划清单，请更新后端后刷新。</p> : null}
        </button>
      </div>
      <div className="flex items-start gap-3 rounded-lg border border-border bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-600">
        <Info className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
        <p><strong className="font-semibold text-slate-800">版本支持说明。</strong>支持结论依据官方资料；参考版本不等于最低要求或已安装版本。</p>
      </div>
      <section className="overflow-hidden rounded-xl border border-border" aria-label="配套版本清单">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
          <div><h3 className="font-semibold text-foreground">配套版本清单</h3><p className="mt-1 text-xs text-muted-foreground">来源：{selected.source} · {plannedActive ? '适配目标' : '当前基线'} Flink {selected.flinkVersion}{selected.checkedOn ? ` · 资料核对：${selected.checkedOn}` : ''}</p></div>
          <div className="flex flex-wrap gap-4"><Link onClick={onNavigate} href="?tab=flink" className="text-sm font-medium text-primary hover:underline">查看实际运行时 →</Link><Link onClick={onNavigate} href="?tab=flink-jars" className="text-sm font-medium text-primary hover:underline">查看 JAR 资源 →</Link></div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <caption className="sr-only">Flink {selected.flinkVersion} 配套组件版本及支持状态</caption>
            <thead className="bg-slate-50 text-xs text-slate-500"><tr>
              <th scope="col" className="px-5 py-3 font-medium">组件</th><th scope="col" className="px-5 py-3 font-medium">配套 / 参考版本</th><th scope="col" className="px-5 py-3 font-medium">用途 / 适配范围</th><th scope="col" className="px-5 py-3 font-medium">支持状态</th>
            </tr></thead>
            <tbody className="divide-y divide-border-subtle">
              {selected.components.map((component) => (
                <tr key={component.name} className="hover:bg-slate-50/60">
                  <th scope="row" className="px-5 py-3 font-medium text-slate-800">{component.name}</th>
                  <td className="px-5 py-3 font-mono text-xs text-slate-700">{component.version || '暂无对应配套版本'}</td>
                  <td className="px-5 py-3 text-slate-500">{component.purpose}{component.sourceUrl ? <a href={component.sourceUrl} target="_blank" rel="noreferrer" className="ml-2 whitespace-nowrap text-primary hover:underline">官方依据 ↗</a> : null}</td>
                  <td className="whitespace-nowrap px-5 py-3"><Badge tone={(component.status?.startsWith('可用') || component.status?.startsWith('支持')) ? 'success' : ['当前配置', '按需使用'].includes(component.status ?? '') ? 'info' : 'warning'}>{component.status || '当前配置'}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <p className="text-sm text-muted-foreground">平台接入要求：RayFlow SQL Runner 按目标 Flink 版本构建与测试，不计入外部组件支持状态。</p>
      {plannedActive ? <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-800">Flink 2.3.x 配套尚不完整，平台暂不支持完整运行组合。</div> : <section>
        <h3 className="flex items-center gap-2 font-semibold text-foreground"><Terminal className="h-4 w-4" />下载与检查</h3>
        <p className="mt-1 text-xs text-muted-foreground">项目根目录执行 · 默认 Flink {data.flinkVersion} · 不支持双版本隔离</p>
        <div className="mt-3 rounded-lg border border-border px-4">
          <CommandRow item={commands[0]} />
          <details className="border-t border-border-subtle">
            <summary className="cursor-pointer py-3 text-sm font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">更多检查命令（3）</summary>
            <div className="divide-y divide-border-subtle pb-1">
              {commands.slice(1).map((item) => <CommandRow key={item.command} item={item} />)}
            </div>
          </details>
        </div>
      </section>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-4 text-sm">
        <span className="flex items-center gap-2 text-slate-500"><BookOpen className="h-4 w-4" />官方资料</span>
        <a href="https://flink.apache.org/downloads/" target="_blank" rel="noreferrer" className="text-primary hover:underline">Flink 发行版本 ↗</a>
        <a href="https://paimon.apache.org/" target="_blank" rel="noreferrer" className="text-primary hover:underline">Paimon 文档 ↗</a>
      </div>
    </div>
  );
}
