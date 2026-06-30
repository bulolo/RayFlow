'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock3,
  Play,
  Plus,
  Server,
} from 'lucide-react';
import {
  type FlinkCluster,
  type FlinkJob,
  useListFlinkClusters,
  useListFlinkJobs,
} from '@/lib/sdk';
import { getToken } from '@/lib/auth';
import { Badge, Button, Card } from '@/components/ui';
import { fallbackJobs, statusTone } from '@/lib/mock';

function normalizeJobs(data: { records?: FlinkJob[] } | FlinkJob[] | undefined) {
  if (Array.isArray(data)) return data;
  return data?.records ?? [];
}

export function OverviewPanel() {
  const [hasToken, setHasToken] = useState(() => Boolean(getToken()));

  useEffect(() => {
    const syncToken = () => setHasToken(Boolean(getToken()));
    window.addEventListener('storage', syncToken);
    window.addEventListener('rayflow-auth-change', syncToken);
    return () => {
      window.removeEventListener('storage', syncToken);
      window.removeEventListener('rayflow-auth-change', syncToken);
    };
  }, []);

  const clusters = useListFlinkClusters({ query: { enabled: hasToken } });
  const jobs = useListFlinkJobs({ current: 1, size: 100 }, { query: { enabled: hasToken } });

  const jobRows = hasToken ? normalizeJobs(jobs.data) : fallbackJobs;
  const currentJobs = jobRows.length ? jobRows : fallbackJobs;
  const clusterRows = clusters.data ?? [];

  const runningJobs = currentJobs.filter((job) => job.status === 'RUNNING');
  const failedJobs = currentJobs.filter((job) => job.status === 'FAILED');
  const stoppedJobs = currentJobs.filter((job) => ['CANCELED', 'FINISHED', 'STOPPED'].includes(job.status ?? ''));
  const healthyClusters = clusterRows.filter((cluster) => cluster.status === 'RUNNING');

  return (
    <div className="space-y-4">
      <section className="grid gap-3 md:grid-cols-4">
        <MetricCard icon={Activity} label="作业总数" value={currentJobs.length} sub="当前纳管 Flink 作业" />
        <MetricCard icon={Play} label="运行中" value={runningJobs.length} sub="正在 Flink 集群执行" tone="success" />
        <MetricCard icon={AlertTriangle} label="异常" value={failedJobs.length} sub="需要优先处理" tone={failedJobs.length ? 'danger' : 'neutral'} />
        <MetricCard icon={Server} label="健康集群" value={`${healthyClusters.length}/${clusterRows.length}`} sub="可提交运行资源" tone="info" />
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="overflow-hidden">
          <div className="flex h-14 items-center justify-between border-b border-border-subtle px-5">
            <div>
              <div className="text-sm font-bold text-slate-900">重点作业</div>
              <div className="text-xs font-semibold text-slate-400">优先展示异常，其次展示运行中作业</div>
            </div>
            <Button asChild variant="primary" className="h-8 rounded-lg px-3 text-xs font-bold">
              <Link href="/jobs">
                <Plus className="h-3.5 w-3.5" />
                新建作业
              </Link>
            </Button>
          </div>
          <div className="divide-y divide-border-subtle">
            {(failedJobs.length ? failedJobs : runningJobs.length ? runningJobs : currentJobs).slice(0, 8).map((job) => (
              <JobRow key={job.id ?? job.jobName} job={job} />
            ))}
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="overflow-hidden">
            <div className="flex h-14 items-center justify-between border-b border-border-subtle px-5">
              <div>
                <div className="text-sm font-bold text-slate-900">集群状态</div>
                <div className="text-xs font-semibold text-slate-400">作业提交目标</div>
              </div>
              <Badge tone={healthyClusters.length === clusterRows.length ? 'success' : 'warning'}>
                {healthyClusters.length}/{clusterRows.length}
              </Badge>
            </div>
            <div className="divide-y divide-border-subtle">
              {(clusterRows.length ? clusterRows : []).slice(0, 5).map((cluster) => (
                <ClusterRow key={cluster.id ?? cluster.clusterName} cluster={cluster} />
              ))}
              {!clusterRows.length && (
                <div className="p-5 text-sm font-semibold text-slate-500">暂无集群配置</div>
              )}
            </div>
          </Card>

          <Card className="p-5">
            <div className="text-sm font-bold text-slate-900">运行分布</div>
            <div className="mt-4 space-y-3">
              <StatusLine label="运行中" value={runningJobs.length} total={currentJobs.length} tone="bg-emerald-500" />
              <StatusLine label="异常" value={failedJobs.length} total={currentJobs.length} tone="bg-rose-500" />
              <StatusLine label="已停止/完成" value={stoppedJobs.length} total={currentJobs.length} tone="bg-slate-400" />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  sub,
  tone = 'neutral',
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  sub: string;
  tone?: 'neutral' | 'success' | 'danger' | 'info';
  value: number | string;
}) {
  const styles = {
    neutral: 'bg-slate-50 text-slate-600 border-slate-200',
    success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    danger: 'bg-rose-50 text-rose-700 border-rose-200',
    info: 'bg-blue-50 text-blue-700 border-blue-200',
  };

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-bold text-slate-500">{label}</div>
          <div className="mt-2 text-2xl font-black tracking-tight text-slate-950">{value}</div>
          <div className="mt-1 text-xs font-semibold text-slate-400">{sub}</div>
        </div>
        <div className={`rounded-lg border p-2 ${styles[tone]}`}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
    </Card>
  );
}

function JobRow({ job }: { job: FlinkJob }) {
  return (
    <Link href="/jobs" className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-slate-50">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/10 bg-primary/5 text-primary">
          {job.status === 'RUNNING' ? <Activity className="h-4 w-4" /> : <Clock3 className="h-4 w-4" />}
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-slate-900">{job.jobName || '-'}</div>
          <div className="mt-0.5 truncate text-xs font-semibold text-slate-400">
            {job.description || `${job.jobType || 'SQL'} · 并行度 ${job.parallelism ?? 1}`}
          </div>
        </div>
      </div>
      <Badge tone={statusTone(job.status)}>{job.status || 'UNKNOWN'}</Badge>
    </Link>
  );
}

function ClusterRow({ cluster }: { cluster: FlinkCluster }) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-3.5">
      <div className="min-w-0">
        <div className="truncate text-sm font-bold text-slate-900">{cluster.clusterName || '-'}</div>
        <div className="mt-0.5 truncate text-xs font-semibold text-slate-400">{cluster.address || cluster.clusterType || '-'}</div>
      </div>
      <Badge tone={statusTone(cluster.status)}>{cluster.status || 'UNKNOWN'}</Badge>
    </div>
  );
}

function StatusLine({
  label,
  tone,
  total,
  value,
}: {
  label: string;
  tone: string;
  total: number;
  value: number;
}) {
  const percent = total > 0 ? Math.round((value / total) * 100) : 0;

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-xs font-bold text-slate-500">
        <span>{label}</span>
        <span>{value}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
