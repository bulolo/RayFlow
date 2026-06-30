'use client';

import { CircleDot, Sparkles, Activity, Server, Network, Boxes } from 'lucide-react';
import {
  type FlinkCluster,
  type FlinkJob,
  type FlussTopic,
  type PaimonCatalog,
  useListFlinkClusters,
  useListFlinkJobs,
  useListFlussTopics,
  useListPaimonCatalogs,
} from '@/lib/sdk';
import { getToken } from '@/lib/auth';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { Badge, Button, Card } from '@/components/ui';

import { fallbackJobs, statusTone } from '@/lib/mock';

function normalizeJobs(data: { records?: FlinkJob[] } | FlinkJob[] | undefined) {
  if (Array.isArray(data)) return data;
  return data?.records ?? [];
}

export function OverviewPanel() {
  const [hasToken, setHasToken] = useState(false);

  useEffect(() => {
    setHasToken(Boolean(getToken()));
    const syncToken = () => setHasToken(Boolean(getToken()));
    window.addEventListener('storage', syncToken);
    window.addEventListener('rayflow-auth-change', syncToken);
    return () => {
      window.removeEventListener('storage', syncToken);
      window.removeEventListener('rayflow-auth-change', syncToken);
    };
  }, []);

  const clusters = useListFlinkClusters({ query: { enabled: hasToken } });
  const jobs = useListFlinkJobs({ current: 1, size: 20 }, { query: { enabled: hasToken } });
  const fluss = useListFlussTopics(undefined, { query: { enabled: hasToken } });
  const paimon = useListPaimonCatalogs({ query: { enabled: hasToken } });

  const jobRows = normalizeJobs(jobs.data);
  const runningJobs = jobRows.filter((job) => job.status === 'RUNNING').length;
  const healthyClusters = (clusters.data ?? []).filter((cluster) => cluster.status === 'RUNNING').length;

  return (
    <div className="space-y-6">
      <OverviewCards
        runningJobs={runningJobs}
        clusters={clusters.data?.length ?? 0}
        healthyClusters={healthyClusters}
        topics={fluss.data?.length ?? 0}
        catalogs={paimon.data?.length ?? 0}
      />
      <OverviewPanelLayout
        clusters={clusters.data ?? []}
        jobs={jobRows.length ? jobRows : fallbackJobs}
        fluss={fluss.data ?? []}
        paimon={paimon.data ?? []}
      />
    </div>
  );
}

function OverviewCards({
  runningJobs,
  clusters,
  healthyClusters,
  topics,
  catalogs,
}: {
  runningJobs: number;
  clusters: number;
  healthyClusters: number;
  topics: number;
  catalogs: number;
}) {
  const cards = [
    { label: '运行中作业', value: runningJobs, icon: Activity, tone: 'text-emerald-600 border border-emerald-500/15', bg: 'bg-emerald-500/8', sub: '实时作业状态' },
    { label: '健康集群', value: `${healthyClusters}/${clusters}`, icon: Server, tone: 'text-blue-600 border border-blue-500/15', bg: 'bg-blue-500/8', sub: '计算资源池' },
    { label: 'Fluss 主题', value: topics, icon: Network, tone: 'text-violet-600 border border-violet-500/15', bg: 'bg-violet-500/8', sub: '实时消息主题' },
    { label: 'Paimon 目录', value: catalogs, icon: Boxes, tone: 'text-amber-600 border border-amber-500/15', bg: 'bg-amber-500/8', sub: '湖仓资产入口' },
  ];

  return (
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <Card key={card.label} className="p-6 hover:shadow-[0_12px_30px_-4px_rgba(15,23,42,0.06),0_4px_12px_-2px_rgba(15,23,42,0.02)] hover:-translate-y-0.5 duration-300 ease-out cursor-pointer">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-slate-500">{card.label}</div>
                <div className="mt-2 text-2xl font-bold tracking-tight text-slate-900">{card.value}</div>
                <div className="mt-1 text-xs font-medium text-slate-400">{card.sub}</div>
              </div>
              <div className={cn('rounded-lg p-2.5', card.bg)}>
                <Icon className={cn('h-5 w-5', card.tone)} />
              </div>
            </div>
          </Card>
        );
      })}
    </section>
  );
}

function OverviewPanelLayout({
  clusters,
  jobs,
  fluss,
  paimon,
}: {
  clusters: FlinkCluster[];
  jobs: FlinkJob[];
  fluss: FlussTopic[];
  paimon: PaimonCatalog[];
}) {
  const riskItems = [
    ['Savepoint 策略', '2 个作业未配置定期 Savepoint', 'warning'],
    ['告警渠道', '默认告警渠道可用，生产渠道待确认', 'info'],
    ['集群容量', clusters.length ? '集群资源池已登记' : '还没有登记运行集群', clusters.length ? 'success' : 'warning'],
  ] as const;

  return (
    <div className="grid gap-6 xl:grid-cols-[1.25fr_0.75fr]">
      <Card className="p-6">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">调度视图</h2>
            <p className="text-xs font-semibold text-slate-400">最近需要关注的作业与资源状态</p>
          </div>
          <Button variant="primary" className="h-9 rounded-lg">
            <Sparkles className="h-4 w-4" />
            新建发布
          </Button>
        </div>
        <div className="grid gap-3">
          {jobs.slice(0, 4).map((job) => (
            <div key={job.id} className="flex items-center justify-between rounded-lg border border-slate-200/50 bg-white p-3.5 hover:border-primary/20 hover:shadow-[0_2px_8px_-2px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 transition-all duration-300 ease-out">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded bg-primary/5 text-primary border border-primary/10">
                  <CircleDot className="h-4 w-4 animate-pulse" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-slate-800">{job.jobName}</div>
                  <div className="text-xs text-slate-400 font-semibold">{job.jobType} · 并行度 {job.parallelism ?? 1}</div>
                </div>
              </div>
              <Badge tone={statusTone(job.status)}>{job.status}</Badge>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-6">
        <h2 className="text-base font-bold text-slate-900">待处理事项</h2>
        <div className="mt-5 space-y-3">
          {riskItems.map(([label, value, tone]) => (
            <div key={label} className="flex items-center justify-between rounded-lg border border-slate-200/50 bg-white px-4 py-3 hover:border-primary/20 hover:shadow-[0_2px_8px_-2px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 transition-all duration-300 ease-out">
              <div>
                <div className="text-sm font-bold text-slate-800">{label}</div>
                <div className="mt-0.5 text-xs text-slate-400 font-semibold">{value}</div>
              </div>
              <Badge tone={tone}>{tone.toUpperCase()}</Badge>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-6 xl:col-span-2">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">数据资产概览</h2>
            <p className="text-xs font-semibold text-slate-400">Fluss 主题与 Paimon 目录的当前登记情况</p>
          </div>
          <Badge tone="info">{fluss.length + paimon.length} 个资产</Badge>
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          <AssetSummary title="Fluss 主题" items={fluss.map((topic) => [topic.topicName ?? '-', `${topic.bucketCount ?? 0} 个分区`, topic.status ?? '未知'])} />
          <AssetSummary title="Paimon 目录" items={paimon.map((catalog) => [catalog.catalogName ?? '-', catalog.metastoreType ?? '-', catalog.status ?? '未知'])} />
        </div>
      </Card>
    </div>
  );
}

function AssetSummary({ items, title }: { items: Array<[string, string, string]>; title: string }) {
  return (
    <div className="rounded-xl border border-slate-200/55 bg-slate-50/25 p-4 shadow-[inset_0_1px_2px_rgba(15,23,42,0.01)]">
      <div className="mb-3.5 text-sm font-bold text-slate-800">{title}</div>
      <div className="space-y-2">
        {(items.length ? items : [['暂无数据', '等待登记资源', '未知']]).slice(0, 5).map(([name, meta, status]) => (
          <div key={`${title}-${name}`} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/50 bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.015)] hover:border-primary/20 transition-colors duration-200">
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-slate-800">{name}</div>
              <div className="text-xs text-slate-400 font-semibold">{meta}</div>
            </div>
            <Badge tone={statusTone(status)}>{status}</Badge>
          </div>
        ))}
      </div>
    </div>
  );
}
