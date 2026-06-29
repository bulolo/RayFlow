'use client';

import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import {
  Activity,
  Bell,
  BookOpen,
  Boxes,
  ChevronRight,
  CircleDot,
  Database,
  Gauge,
  LogOut,
  Network,
  PlayCircle,
  RefreshCw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  UserRound,
  Waypoints,
  X,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  type FlinkCluster,
  type FlinkJob,
  type FlussTopic,
  type PaimonCatalog,
  useCreateFlinkCluster,
  useGetCurrentUser,
  useGetHealth,
  useListFlinkClusters,
  useListFlinkJobs,
  useListFlussTopics,
  useListPaimonCatalogs,
  useLogout,
} from '@/lib/sdk';
import { clearSession, getCurrentUser, getToken, type AuthUser } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { Badge, Button, Card } from '@/components/ui';
import { DataTable } from '@/components/data-table';

type ViewKey = 'overview' | 'jobs' | 'fluss' | 'paimon';

const navItems: Array<{ key: ViewKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: '总览', icon: Gauge },
  { key: 'jobs', label: 'Flink 作业', icon: PlayCircle },
  { key: 'fluss', label: 'Fluss 主题', icon: Network },
  { key: 'paimon', label: 'Paimon 目录', icon: Database },
];

const fallbackJobs: FlinkJob[] = [
  { id: 1, jobName: 'ods-user-events', jobType: 'SQL', status: 'RUNNING', parallelism: 4 },
  { id: 2, jobName: 'dwd-order-wide', jobType: 'JAR', status: 'CREATED', parallelism: 2 },
];

const viewTitles: Record<ViewKey, string> = {
  overview: '总览',
  jobs: 'Flink 作业',
  fluss: 'Fluss 主题',
  paimon: 'Paimon 目录',
};

function statusTone(status?: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  if (!status) return 'neutral';
  if (['RUNNING', 'UP', 'ACTIVE'].includes(status)) return 'success';
  if (['CREATED', 'PENDING', 'STOPPED'].includes(status)) return 'warning';
  if (['FAILED', 'UNREACHABLE', 'ERROR'].includes(status)) return 'danger';
  return 'info';
}

function normalizeJobs(data: { records?: FlinkJob[] } | FlinkJob[] | undefined) {
  if (Array.isArray(data)) return data;
  return data?.records ?? [];
}

export function AdminDashboard() {
  const pathname = usePathname();
  const router = useRouter();

  const rawView = pathname.split('/').filter(Boolean)[0];
  const activeView = (['overview', 'jobs', 'fluss', 'paimon'].includes(rawView || '') 
    ? rawView 
    : 'overview') as ViewKey;

  const setActiveView = (view: ViewKey) => {
    if (view === 'overview') {
      router.push('/');
    } else {
      router.push(`/${view}`);
    }
  };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [hasToken, setHasToken] = useState(false);
  const [orgOpen, setOrgOpen] = useState(false);
  const [selectedOrg, setSelectedOrg] = useState('默认组织');
  const health = useGetHealth();
  const currentUser = useGetCurrentUser({ query: { enabled: hasToken, retry: false } });
  const logout = useLogout();
  const clusters = useListFlinkClusters({ query: { enabled: hasToken } });
  const jobs = useListFlinkJobs({ current: 1, size: 20 }, { query: { enabled: hasToken } });
  const fluss = useListFlussTopics({ query: { enabled: hasToken } });
  const paimon = useListPaimonCatalogs({ query: { enabled: hasToken } });

  const jobRows = normalizeJobs(jobs.data);
  const runningJobs = jobRows.filter((job) => job.status === 'RUNNING').length;
  const healthyClusters = (clusters.data ?? []).filter((cluster) => cluster.status === 'RUNNING').length;
  const appVersion = health.data?.version ?? '0.1.0';

  useEffect(() => {
    const syncUser = () => {
      setHasToken(Boolean(getToken()));
      setUser(getCurrentUser());
    };
    syncUser();
    window.addEventListener('storage', syncUser);
    window.addEventListener('rayflow-auth-change', syncUser);
    return () => {
      window.removeEventListener('storage', syncUser);
      window.removeEventListener('rayflow-auth-change', syncUser);
    };
  }, []);

  useEffect(() => {
    if (currentUser.data) {
      setUser(currentUser.data);
    }
  }, [currentUser.data]);

  return (
    <div className="min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-72 bg-slate-950 px-4 py-6 shadow-[4px_0_24px_rgba(0,0,0,0.15)] overflow-hidden lg:block">
        {/* 动态流动数据网格与光晕 */}
        <div className="absolute inset-0 data-stream-bg opacity-[0.12] pointer-events-none" />
        <div className="absolute top-[-100px] right-[-100px] w-[250px] h-[250px] rounded-full bg-primary/20 blur-[70px] pointer-events-none" />
        <div className="absolute bottom-[-100px] left-[-100px] w-[200px] h-[200px] rounded-full bg-blue-500/10 blur-[60px] pointer-events-none" />

        <div className="relative z-10 mb-8 flex items-center gap-3 px-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-primary to-blue-600 text-white shadow-md shadow-primary/20">
            <Waypoints className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-bold tracking-tight text-white">RayFlow</div>
            <div className="text-[10px] font-semibold tracking-wider text-slate-400">湖仓湖流一体</div>
          </div>
        </div>

        <nav className="relative z-10 space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const selected = activeView === item.key;
            return (
              <button
                key={item.key}
                onClick={() => setActiveView(item.key)}
                className={cn(
                  'flex h-10 w-full items-center gap-3 rounded-lg px-3.5 text-left text-sm font-semibold transition duration-150',
                  selected
                    ? 'bg-primary/20 text-white border border-primary/25 shadow-md shadow-primary/10'
                    : 'text-slate-400 hover:bg-white/5 hover:text-white',
                )}
              >
                <Icon className={cn('h-4.5 w-4.5 transition duration-150', selected ? 'text-primary' : 'text-slate-500 group-hover:text-white')} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="absolute bottom-6 left-4 right-4 space-y-4 z-10">
          <div className="space-y-1">
            <a
              className="flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-semibold text-slate-400 transition hover:bg-white/5 hover:text-white"
              href="/doc.html"
              target="_blank"
            >
              <BookOpen className="h-4 w-4" />
              API 接口文档
            </a>
          </div>
          <div className="border-t border-white/10 pt-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[9px] font-extrabold uppercase tracking-[0.2em] text-slate-500">
                RayFlow Console
              </span>
              <div className="flex items-center gap-1.5">
                <span className="rounded-md border border-emerald-950 bg-emerald-950/40 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                  DEV
                </span>
                <span className="rounded-md border border-blue-950 bg-blue-950/40 px-1.5 py-0.5 text-[9px] font-bold text-blue-400">
                  v{appVersion}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-center text-[10px] font-medium text-slate-500">
              <span>© 2026 RayFlow Team</span>
            </div>
          </div>
        </div>
      </aside>

      <main className="lg:pl-72">
        <header className="sticky top-0 z-10 border-b border-slate-200/60 bg-white/75 backdrop-blur-md">
          <div className="flex h-16 items-center justify-between gap-4 px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-4">
              <div className="lg:hidden flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-primary to-blue-600 text-white shadow-sm">
                <Waypoints className="h-4 w-4" />
              </div>
              <div className="lg:hidden">
                <div className="text-base font-bold text-slate-900">RayFlow</div>
              </div>
              
              {/* 租户（组织）切换器 */}
              <div className="relative hidden lg:block">
                <button
                  onClick={() => setOrgOpen(!orgOpen)}
                  className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 shadow-sm hover:border-slate-300 transition duration-150 text-xs font-bold text-slate-700 active:scale-[0.98]"
                >
                  <div className="flex h-5 w-5 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Network className="h-3.5 w-3.5" />
                  </div>
                  <span>{selectedOrg}</span>
                  <ChevronRight className="h-3 w-3 rotate-90 text-slate-400" />
                </button>

                {orgOpen && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setOrgOpen(false)} />
                    <div className="absolute left-0 mt-2 w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl z-40 animate-in fade-in-50 slide-in-from-top-1 duration-100">
                      {['默认组织', '大数据中心', '金融运维部'].map((org) => (
                        <button
                          key={org}
                          onClick={() => {
                            setSelectedOrg(org);
                            setOrgOpen(false);
                          }}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-bold transition duration-150",
                            selectedOrg === org
                              ? "bg-primary/10 text-primary"
                              : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                          )}
                        >
                          {org}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <Button
                aria-label="系统设置"
                onClick={() => setSettingsOpen(true)}
                title="系统设置"
                className="h-9 w-9 p-0"
              >
                <Settings className="h-4 w-4" />
              </Button>
              {user ? (
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-sm">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-600 font-semibold text-sm">
                    <UserRound className="h-4 w-4 text-slate-500" />
                  </div>
                  <div className="hidden leading-tight md:block">
                    <div className="text-xs font-semibold text-slate-800">{user.nickname}</div>
                    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{user.role}</div>
                  </div>
                  <button
                    className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 ml-1"
                    onClick={() => {
                      logout.mutate(undefined, {
                        onSettled: () => {
                          clearSession();
                          setHasToken(false);
                          setUser(null);
                        },
                      });
                    }}
                    title="退出登录"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <Button asChild variant="primary" className="h-9">
                  <Link href="/login">
                    <UserRound className="h-4 w-4" />
                    登录
                  </Link>
                </Button>
              )}
            </div>
          </div>
        </header>

        <div className="space-y-6 px-6 py-6 lg:px-8">
          <div className="border-b border-slate-100 pb-5">
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
              {viewTitles[activeView]}
            </h1>
            <p className="mt-1 text-xs font-semibold text-slate-400">
              {activeView === 'overview' && '实时流处理与湖仓一体控制台'}
              {activeView === 'jobs' && '提交作业、配置发布策略并监控运行状态。'}
              {activeView === 'fluss' && '创建 Topic、配置分区副本和数据保留策略。'}
              {activeView === 'paimon' && '登记 Catalog、Warehouse 及对象存储连接参数。'}
            </p>
          </div>
          {activeView === 'overview' ? (
            <>
              <OverviewCards
                runningJobs={runningJobs}
                clusters={clusters.data?.length ?? 0}
                healthyClusters={healthyClusters}
                topics={fluss.data?.length ?? 0}
                catalogs={paimon.data?.length ?? 0}
              />
              <OverviewPanel
                clusters={clusters.data ?? []}
                jobs={jobRows.length ? jobRows : fallbackJobs}
                fluss={fluss.data ?? []}
                paimon={paimon.data ?? []}
              />
            </>
          ) : (
            <ResourcePanel
              view={activeView}
              clusters={clusters.data ?? []}
              jobs={jobRows.length ? jobRows : fallbackJobs}
              fluss={fluss.data ?? []}
              paimon={paimon.data ?? []}
            />
          )}
        </div>
      </main>
      <SettingsModal
        clusters={clusters.data ?? []}
        onCreated={() => void clusters.refetch()}
        onOpenChange={setSettingsOpen}
        open={settingsOpen}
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
    { label: '运行中作业', value: runningJobs, icon: Activity, tone: 'text-emerald-600', bg: 'bg-emerald-50', sub: '实时作业状态' },
    { label: '健康集群', value: `${healthyClusters}/${clusters}`, icon: Server, tone: 'text-blue-600', bg: 'bg-blue-50', sub: '计算资源池' },
    { label: 'Fluss 主题', value: topics, icon: Network, tone: 'text-violet-600', bg: 'bg-violet-50', sub: '实时消息主题' },
    { label: 'Paimon 目录', value: catalogs, icon: Boxes, tone: 'text-amber-600', bg: 'bg-amber-50', sub: '湖仓资产入口' },
  ];

  return (
    <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <Card key={card.label} className="p-5 hover:shadow-md hover:-translate-y-0.5 duration-200 cursor-pointer">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-slate-500">{card.label}</div>
                <div className="mt-2 text-2xl font-semibold text-slate-950">{card.value}</div>
                <div className="mt-1 text-xs text-slate-500">{card.sub}</div>
              </div>
              <div className={cn('rounded-xl p-2.5 shadow-sm', card.bg)}>
                <Icon className={cn('h-5 w-5', card.tone)} />
              </div>
            </div>
          </Card>
        );
      })}
    </section>
  );
}

function OverviewPanel({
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
            <p className="text-xs font-medium text-slate-400">最近需要关注的作业与资源状态</p>
          </div>
          <Button variant="primary" className="h-9">
            <Sparkles className="h-4 w-4" />
            新建发布
          </Button>
        </div>
        <div className="grid gap-3">
          {jobs.slice(0, 4).map((job) => (
            <div key={job.id} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/40 p-3.5 hover:bg-slate-50/80 transition duration-150">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-primary shadow-sm border border-slate-100">
                  <CircleDot className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-slate-800">{job.jobName}</div>
                  <div className="text-xs text-slate-400 font-medium">{job.jobType} · parallelism {job.parallelism ?? 1}</div>
                </div>
              </div>
              <Badge tone={statusTone(job.status)}>{job.status}</Badge>
            </div>
          ))}
        </div>
      </Card>

      <Card className="p-6">
        <h2 className="text-base font-bold text-slate-900">待处理事项</h2>
        <div className="mt-5 space-y-3.5">
          {riskItems.map(([label, value, tone]) => (
            <div key={label} className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/30 px-4 py-3 hover:bg-slate-50/70 transition duration-150">
              <div>
                <div className="text-sm font-semibold text-slate-800">{label}</div>
                <div className="mt-0.5 text-xs text-slate-400 font-medium">{value}</div>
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
            <p className="text-xs font-medium text-slate-400">Fluss 主题与 Paimon 目录的当前登记情况</p>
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

function ResourcePanel({
  view,
  clusters,
  jobs,
  fluss,
  paimon,
}: {
  view: ViewKey;
  clusters: FlinkCluster[];
  jobs: FlinkJob[];
  fluss: FlussTopic[];
  paimon: PaimonCatalog[];
}) {
  if (view === 'jobs') return <FlinkJobsPage clusters={clusters} jobs={jobs} />;
  if (view === 'fluss') return <FlussTopicsPage topics={fluss} />;
  return <PaimonCatalogsPage catalogs={paimon} />;
}

function AssetSummary({ items, title }: { items: Array<[string, string, string]>; title: string }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/40 p-4">
      <div className="mb-3.5 text-sm font-bold text-slate-800">{title}</div>
      <div className="space-y-2">
        {(items.length ? items : [['暂无数据', '等待登记资源', '未知']]).slice(0, 5).map(([name, meta, status]) => (
          <div key={`${title}-${name}`} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100/50 bg-white px-3 py-2.5 shadow-sm">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-slate-800">{name}</div>
              <div className="text-xs text-slate-400 font-medium">{meta}</div>
            </div>
            <Badge tone={statusTone(status)}>{status}</Badge>
          </div>
        ))}
      </div>
    </div>
  );
}

function FlinkJobsPage({ clusters, jobs }: { clusters: FlinkCluster[]; jobs: FlinkJob[] }) {
  const [createOpen, setCreateOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<FlinkJob | null>(null);
  const running = jobs.filter((job) => job.status === 'RUNNING').length;
  const failed = jobs.filter((job) => job.status === 'FAILED').length;
  const totalParallelism = jobs.reduce((sum, job) => sum + (job.parallelism ?? 0), 0);

  return (
    <div className="space-y-5">
      <section className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="text-sm text-slate-500">运行中</div>
          <div className="mt-2 text-2xl font-semibold text-slate-950">{running}/{jobs.length}</div>
          <div className="mt-1 text-xs text-slate-500">Running jobs</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500">总并行度</div>
          <div className="mt-2 text-2xl font-semibold text-slate-950">{totalParallelism || '-'}</div>
          <div className="mt-1 text-xs text-slate-500">Allocated parallelism</div>
        </Card>
        <Card className="p-4">
          <div className="text-sm text-slate-500">异常作业</div>
          <div className="mt-2 text-2xl font-semibold text-slate-950">{failed}</div>
          <div className="mt-1 text-xs text-slate-500">需要确认告警和日志</div>
        </Card>
      </section>

      <Card className="p-5">
        <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-slate-950">作业发布</h2>
            <p className="text-sm text-slate-500">提交 SQL/JAR 作业，选择运行集群并配置发布策略。</p>
          </div>
          <Button onClick={() => setCreateOpen(true)} variant="primary">
            新建作业
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <OperationTile title="SQL 作业" description="从 SQL 模板或编辑器创建流式作业。" />
          <OperationTile title="JAR 作业" description="上传 Jar 包并配置入口类与运行参数。" />
          <OperationTile title="Savepoint 恢复" description="基于历史 Savepoint 创建恢复发布。" />
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-950">作业列表</h2>
            <p className="text-sm text-slate-500">运行状态、Flink Job ID、并行度和 Savepoint 操作。</p>
          </div>
          <Button>
            <RefreshCw className="h-4 w-4" />
            同步状态
          </Button>
        </div>
        <JobTable data={jobs} onEdit={setEditingJob} />
      </Card>
      <CreateModal onOpenChange={setCreateOpen} open={createOpen} submitLabel="创建作业" title="新建 Flink Job">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="作业名称" placeholder="dwd-order-wide" />
          <label>
            <span className="mb-1.5 block text-xs font-medium text-slate-500">作业类型</span>
            <select className="h-9 w-full rounded-md border border-border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15">
              <option>SQL</option>
              <option>JAR</option>
              <option>Python</option>
            </select>
          </label>
          <label>
            <span className="mb-1.5 block text-xs font-medium text-slate-500">运行集群</span>
            <select className="h-9 w-full rounded-md border border-border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15">
              {(clusters.length ? clusters : [{ clusterName: '未登记集群' }]).map((cluster) => (
                <option key={cluster.clusterName}>{cluster.clusterName}</option>
              ))}
            </select>
          </label>
          <Field label="并行度" placeholder="1" type="number" />
        </div>
      </CreateModal>
      <CreateModal onOpenChange={(open) => !open && setEditingJob(null)} open={Boolean(editingJob)} submitLabel="保存变更" title={`编辑 Flink Job · ${editingJob?.jobName ?? ''}`}>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="作业名称" placeholder={editingJob?.jobName ?? 'dwd-order-wide'} />
          <Field label="Flink Job ID" placeholder={editingJob?.flinkJobId ?? '运行后生成'} />
          <Field label="并行度" placeholder={String(editingJob?.parallelism ?? 1)} type="number" />
          <label>
            <span className="mb-1.5 block text-xs font-medium text-slate-500">发布动作</span>
            <select className="h-9 w-full rounded-md border border-border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15">
              <option>更新配置</option>
              <option>触发 Savepoint</option>
              <option>停止作业</option>
              <option>从 Savepoint 恢复</option>
            </select>
          </label>
        </div>
      </CreateModal>
    </div>
  );
}

function FlussTopicsPage({ topics }: { topics: FlussTopic[] }) {
  const [createOpen, setCreateOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState<FlussTopic | null>(null);
  const buckets = topics.reduce((sum, topic) => sum + (topic.bucketCount ?? 0), 0);
  return (
    <div className="space-y-5">
      <section className="grid gap-4 md:grid-cols-3">
        <Card className="p-4"><div className="text-sm text-slate-500">Topics</div><div className="mt-2 text-2xl font-semibold text-slate-950">{topics.length}</div><div className="mt-1 text-xs text-slate-500">已登记主题</div></Card>
        <Card className="p-4"><div className="text-sm text-slate-500">Buckets</div><div className="mt-2 text-2xl font-semibold text-slate-950">{buckets}</div><div className="mt-1 text-xs text-slate-500">总 Bucket 数</div></Card>
        <Card className="p-4"><div className="text-sm text-slate-500">Schema 策略</div><div className="mt-2 text-2xl font-semibold text-slate-950">兼容</div><div className="mt-1 text-xs text-slate-500">默认向后兼容</div></Card>
      </section>
      <Card className="p-5">
        <div className="mb-5 flex items-center justify-between">
          <div><h2 className="text-base font-semibold text-slate-950">Topic 管理</h2><p className="text-sm text-slate-500">创建 Topic、配置分区副本和保留策略。</p></div>
          <Button onClick={() => setCreateOpen(true)} variant="primary">新建 Topic<ChevronRight className="h-4 w-4" /></Button>
        </div>
        <FlussTable data={topics} onEdit={setEditingTopic} />
      </Card>
      <CreateModal onOpenChange={setCreateOpen} open={createOpen} submitLabel="创建 Topic" title="新建 Fluss Topic">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Topic 名称" placeholder="ods_user_events" />
          <Field label="Namespace" placeholder="default" />
          <Field label="Bucket 数" placeholder="6" type="number" />
          <Field label="副本数" placeholder="3" type="number" />
        </div>
      </CreateModal>
      <CreateModal onOpenChange={(open) => !open && setEditingTopic(null)} open={Boolean(editingTopic)} submitLabel="保存 Topic" title={`编辑 Topic · ${editingTopic?.topicName ?? ''}`}>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Topic 名称" placeholder={editingTopic?.topicName ?? 'ods_user_events'} />
          <Field label="Namespace" placeholder={editingTopic?.namespaceName ?? 'default'} />
          <Field label="Bucket 数" placeholder={String(editingTopic?.bucketCount ?? 6)} type="number" />
          <Field label="副本数" placeholder={String(editingTopic?.replicationFactor ?? 3)} type="number" />
        </div>
      </CreateModal>
    </div>
  );
}

function PaimonCatalogsPage({ catalogs }: { catalogs: PaimonCatalog[] }) {
  const [createOpen, setCreateOpen] = useState(false);
  const [editingCatalog, setEditingCatalog] = useState<PaimonCatalog | null>(null);
  return (
    <div className="space-y-5">
      <section className="grid gap-4 md:grid-cols-3">
        <Card className="p-4"><div className="text-sm text-slate-500">Catalogs</div><div className="mt-2 text-2xl font-semibold text-slate-950">{catalogs.length}</div><div className="mt-1 text-xs text-slate-500">湖仓入口</div></Card>
        <Card className="p-4"><div className="text-sm text-slate-500">Warehouse</div><div className="mt-2 text-2xl font-semibold text-slate-950">{catalogs.filter((catalog) => catalog.warehouse).length}</div><div className="mt-1 text-xs text-slate-500">已配置路径</div></Card>
        <Card className="p-4"><div className="text-sm text-slate-500">治理策略</div><div className="mt-2 text-2xl font-semibold text-slate-950">快照</div><div className="mt-1 text-xs text-slate-500">保留与清理</div></Card>
      </section>
      <Card className="p-5">
        <div className="mb-5 flex items-center justify-between">
          <div><h2 className="text-base font-semibold text-slate-950">Catalog 管理</h2><p className="text-sm text-slate-500">登记 Catalog、Warehouse 和对象存储连接参数。</p></div>
          <Button onClick={() => setCreateOpen(true)} variant="primary">新建 Catalog<ChevronRight className="h-4 w-4" /></Button>
        </div>
        <PaimonTable data={catalogs} onEdit={setEditingCatalog} />
      </Card>
      <CreateModal onOpenChange={setCreateOpen} open={createOpen} submitLabel="创建 Catalog" title="新建 Paimon Catalog">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Catalog 名称" placeholder="lakehouse_prod" />
          <Field label="Metastore 类型" placeholder="filesystem / hive / jdbc" />
          <Field label="Warehouse" placeholder="s3://warehouse/paimon" />
          <Field label="配置参数" placeholder='{"s3.endpoint":"..."}' />
        </div>
      </CreateModal>
      <CreateModal onOpenChange={(open) => !open && setEditingCatalog(null)} open={Boolean(editingCatalog)} submitLabel="保存 Catalog" title={`编辑 Catalog · ${editingCatalog?.catalogName ?? ''}`}>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Catalog 名称" placeholder={editingCatalog?.catalogName ?? 'lakehouse_prod'} />
          <Field label="Metastore 类型" placeholder={editingCatalog?.metastoreType ?? 'filesystem'} />
          <Field label="Warehouse" placeholder={editingCatalog?.warehouse ?? 's3://warehouse/paimon'} />
          <Field label="Options" placeholder={editingCatalog?.options ?? '{"key":"value"}'} />
        </div>
      </CreateModal>
    </div>
  );
}

function OperationTile({ description, title }: { description: string; title: string }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 hover:bg-white hover:shadow-[0_4px_20px_rgba(15,23,42,0.04)] hover:border-slate-300 transition-all duration-300 p-5 cursor-pointer">
      <div className="text-sm font-bold text-slate-800">{title}</div>
      <p className="mt-1.5 text-xs leading-5 font-medium text-slate-400">{description}</p>
    </div>
  );
}

function CreateModal({
  children,
  onOpenChange,
  open,
  submitLabel = '创建',
  title,
}: {
  children: React.ReactNode;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  submitLabel?: string;
  title: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex h-14 items-center justify-between border-b border-slate-100 px-6">
          <h2 className="text-sm font-bold text-slate-800">{title}</h2>
          <button
            aria-label="关闭"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-6">{children}</div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/50 px-6 py-4">
          <Button onClick={() => onOpenChange(false)} className="h-9">取消</Button>
          <Button variant="primary" className="h-9">{submitLabel}</Button>
        </div>
      </div>
    </div>
  );
}

type SettingsTabKey = 'alerts' | 'clusters' | 'users' | 'permissions' | 'global';

const settingsTabs: Array<{
  key: SettingsTabKey;
  label: string;
  description: string;
  group: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'global', label: '全局配置', description: '系统级默认参数', group: '配置', icon: SlidersHorizontal },
  { key: 'clusters', label: '集群配置', description: '运行集群与连通性', group: '基础资源', icon: Server },
  { key: 'users', label: '用户管理', description: '账号、状态与登录信息', group: '访问控制', icon: Users },
  { key: 'permissions', label: '权限管理', description: '角色与操作权限', group: '访问控制', icon: ShieldCheck },
  { key: 'alerts', label: '告警渠道', description: '通知方式与告警路由', group: '通知', icon: Bell },
];

function SettingsModal({
  clusters,
  onCreated,
  onOpenChange,
  open,
}: {
  clusters: FlinkCluster[];
  onCreated: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
}) {
  const [activeTab, setActiveTab] = useState<SettingsTabKey>('global');
  const createCluster = useCreateFlinkCluster();
  const [form, setForm] = useState<FlinkCluster>({
    clusterName: '',
    clusterType: 'standalone',
    address: '',
    flinkVersion: '',
    description: '',
    status: 'CREATED',
  });

  async function handleCreateCluster(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await createCluster.mutateAsync({
      data: {
        ...form,
        clusterName: form.clusterName?.trim(),
        address: form.address?.trim(),
        flinkVersion: form.flinkVersion?.trim(),
        description: form.description?.trim(),
      },
    });
    setForm({
      clusterName: '',
      clusterType: 'standalone',
      address: '',
      flinkVersion: '',
      description: '',
      status: 'CREATED',
    });
    onCreated();
  }

  if (!open) return null;

  const active = settingsTabs.find((tab) => tab.key === activeTab) ?? settingsTabs[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm">
      <div className="flex h-[min(760px,88vh)] w-full max-w-6xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <aside className="hidden w-72 shrink-0 border-r border-slate-100 bg-slate-50/50 p-5 md:block">
          <div className="mb-6 flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <Settings className="h-4 w-4 text-primary" />
                系统设置
              </div>
              <p className="mt-1 text-[11px] font-medium leading-4 text-slate-400">平台级配置集中维护。</p>
            </div>
          </div>
          <nav className="space-y-1.5">
            {settingsTabs.map((tab, index) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.key;
              const showGroup = index === 0 || tab.group !== settingsTabs[index - 1].group;
              return (
                <div key={tab.key}>
                  {showGroup ? (
                    <div className="px-3 pb-1.5 pt-3.5 text-[9px] font-extrabold uppercase tracking-[0.2em] text-slate-400">
                      {tab.group}
                    </div>
                  ) : null}
                  <button
                    className={cn(
                      'flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition duration-150',
                      selected
                        ? 'bg-white text-primary shadow-sm border border-slate-200/60'
                        : 'text-slate-500 hover:bg-white hover:text-slate-900 hover:border-slate-100 border border-transparent',
                    )}
                    onClick={() => setActiveTab(tab.key)}
                  >
                    <Icon className="mt-0.5 h-4.5 w-4.5 shrink-0" />
                    <span>
                      <span className="block text-xs font-bold">{tab.label}</span>
                      <span className="mt-0.5 block text-[10px] font-medium text-slate-400">{tab.description}</span>
                    </span>
                  </button>
                </div>
              );
            })}
          </nav>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-100 px-6">
            <div>
              <h2 className="text-sm font-bold text-slate-800">{active.label}</h2>
              <p className="text-xs font-medium text-slate-400">{active.description}</p>
            </div>
            <button
              aria-label="关闭系统设置"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              onClick={() => onOpenChange(false)}
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex gap-2 overflow-x-auto border-b border-slate-100 px-6 py-3.5 md:hidden">
            {settingsTabs.map((tab) => (
              <button
                key={tab.key}
                className={cn(
                  'h-8 shrink-0 rounded-lg px-3 text-xs font-semibold border transition duration-150',
                  activeTab === tab.key ? 'bg-primary/10 text-primary border-primary/20 shadow-sm' : 'text-slate-500 border-transparent hover:bg-slate-50',
                )}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            {activeTab === 'alerts' && <AlertChannelsSettings />}
            {activeTab === 'clusters' && (
              <ClusterSettings
                clusters={clusters}
                createError={createCluster.error}
                creating={createCluster.isPending}
                form={form}
                onFormChange={setForm}
                onSubmit={handleCreateCluster}
              />
            )}
            {activeTab === 'users' && <UserManagementSettings />}
            {activeTab === 'permissions' && <PermissionSettings />}
            {activeTab === 'global' && <GlobalSettings />}
          </div>
        </section>
      </div>
    </div>
  );
}

function SettingsSectionHeader({
  action,
  description,
  title,
}: {
  action?: React.ReactNode;
  description: string;
  title: string;
}) {
  return (
    <div className="mb-6 flex items-start justify-between gap-4">
      <div>
        <h3 className="text-lg font-semibold tracking-tight text-slate-950">{title}</h3>
        <p className="mt-1 text-sm leading-6 text-slate-500">{description}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

function SettingsCard({ children, title }: { children: React.ReactNode; title: string }) {
  return (
    <section className="overflow-hidden rounded-xl border border-border bg-white shadow-sm">
      <div className="border-b border-border bg-slate-50/70 px-5 py-3">
        <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-500">{title}</span>
      </div>
      <div className="divide-y divide-border">{children}</div>
    </section>
  );
}

function SettingsRow({ children, description, label }: { children: React.ReactNode; description: string; label: string }) {
  return (
    <div className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-center md:justify-between">
      <div className="min-w-0 md:mr-8">
        <p className="text-sm font-semibold text-slate-950">{label}</p>
        <p className="mt-0.5 text-sm leading-6 text-slate-500">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function Toggle({ checked = false }: { checked?: boolean }) {
  return (
    <button className={cn('relative h-6 w-10 rounded-full transition', checked ? 'bg-sky-500' : 'bg-slate-300')} type="button">
      <span className={cn('absolute top-1 h-4 w-4 rounded-full bg-white shadow transition', checked ? 'left-5' : 'left-1')} />
    </button>
  );
}

function Field({ label, placeholder, type = 'text' }: { label: string; placeholder?: string; type?: string }) {
  return (
    <label>
      <span className="mb-1.5 block text-xs font-semibold text-slate-500">{label}</span>
      <input
        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-150 focus:border-primary/80 focus:ring-4 focus:ring-primary/10"
        placeholder={placeholder}
        type={type}
      />
    </label>
  );
}

function AlertChannelsSettings() {
  const [creating, setCreating] = useState(false);
  const channels = [
    ['DingTalk Ops', 'DINGTALK', '作业失败、集群不可达', '启用'],
    ['SRE Webhook', 'WEBHOOK', '高优先级运行告警', '启用'],
    ['Email Default', 'EMAIL', '日报与低优先级通知', '停用'],
  ];
  if (creating) {
    return (
      <div className="max-w-5xl space-y-6">
        <SettingsSectionHeader action={<Button onClick={() => setCreating(false)}>返回列表</Button>} description="新增一个可被作业和资源健康检查引用的告警通知渠道。" title="新增告警渠道" />
        <SettingsCard title="渠道配置">
          <div className="grid gap-3 p-5 md:grid-cols-2">
            <Field label="渠道名称" placeholder="Production DingTalk" />
            <label>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">渠道类型</span>
              <select className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-150 focus:border-primary/80 focus:ring-4 focus:ring-primary/10">
                <option>DingTalk</option>
                <option>Webhook</option>
                <option>Email</option>
                <option>Slack</option>
              </select>
            </label>
            <Field label="Webhook / SMTP" placeholder="https://..." />
            <Field label="签名密钥" placeholder="secret" />
          </div>
          <div className="flex justify-end gap-2 px-5 py-4">
            <Button onClick={() => setCreating(false)}>取消</Button>
            <Button variant="primary">保存渠道</Button>
          </div>
        </SettingsCard>
      </div>
    );
  }
  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader action={<Button onClick={() => setCreating(true)} variant="primary">新增渠道</Button>} description="维护组织级通知方式，供作业发布、运行状态和资源健康检查引用。" title="告警渠道" />
      <SettingsCard title="渠道列表">
        {channels.map(([name, type, scope, state]) => (
          <div key={name} className="flex items-center justify-between gap-4 px-5 py-4">
            <div>
              <div className="text-sm font-semibold text-slate-950">{name}</div>
              <div className="mt-1 text-xs text-slate-500">{type} · {scope}</div>
            </div>
            <div className="flex items-center gap-3">
              <Badge tone={state === '启用' ? 'success' : 'neutral'}>{state}</Badge>
              <Button>测试</Button>
            </div>
          </div>
        ))}
      </SettingsCard>
    </div>
  );
}

function ClusterSettings({
  clusters,
  createError,
  creating,
  form,
  onFormChange,
  onSubmit,
}: {
  clusters: FlinkCluster[];
  createError: unknown;
  creating: boolean;
  form: FlinkCluster;
  onFormChange: React.Dispatch<React.SetStateAction<FlinkCluster>>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [creatingPage, setCreatingPage] = useState(false);
  const [editingCluster, setEditingCluster] = useState<FlinkCluster | null>(null);
  if (editingCluster) {
    return (
      <div className="max-w-5xl space-y-6">
        <SettingsSectionHeader action={<Button onClick={() => setEditingCluster(null)}>返回列表</Button>} description="调整集群入口、类型、版本和状态。" title={`编辑集群 · ${editingCluster.clusterName ?? ''}`} />
        <SettingsCard title="集群信息">
          <div className="grid gap-3 p-5 lg:grid-cols-6">
            <Field label="集群名称" placeholder={editingCluster.clusterName ?? 'Local Standalone'} />
            <Field label="类型" placeholder={editingCluster.clusterType ?? 'standalone'} />
            <Field label="JobManager 地址" placeholder={editingCluster.address ?? 'http://localhost:8081'} />
            <Field label="版本" placeholder={editingCluster.flinkVersion ?? '2.0.0'} />
            <Field label="状态" placeholder={editingCluster.status ?? 'CREATED'} />
            <div className="flex items-end"><Button className="h-9 w-full" variant="primary">保存变更</Button></div>
          </div>
        </SettingsCard>
      </div>
    );
  }
  if (creatingPage) {
    return (
      <div className="max-w-5xl space-y-6">
        <SettingsSectionHeader action={<Button onClick={() => setCreatingPage(false)}>返回列表</Button>} description="登记运行集群入口、类型和版本信息。" title="添加集群" />
        <SettingsCard title="集群信息">
          <form className="grid gap-3 p-5 lg:grid-cols-6" onSubmit={onSubmit}>
            <label className="lg:col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-slate-500">集群名称</span>
              <input required value={form.clusterName ?? ''} onChange={(event) => onFormChange((value) => ({ ...value, clusterName: event.target.value }))} className="h-9 w-full rounded-md border border-border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" placeholder="Local Standalone" />
            </label>
            <label>
              <span className="mb-1.5 block text-xs font-medium text-slate-500">类型</span>
              <select value={form.clusterType ?? 'standalone'} onChange={(event) => onFormChange((value) => ({ ...value, clusterType: event.target.value }))} className="h-9 w-full rounded-md border border-border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15">
                <option value="standalone">standalone</option>
                <option value="yarn">yarn</option>
                <option value="kubernetes">kubernetes</option>
              </select>
            </label>
            <label className="lg:col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-slate-500">JobManager 地址</span>
              <input required value={form.address ?? ''} onChange={(event) => onFormChange((value) => ({ ...value, address: event.target.value }))} className="h-9 w-full rounded-md border border-border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" placeholder="http://localhost:8081" />
            </label>
            <label>
              <span className="mb-1.5 block text-xs font-medium text-slate-500">版本</span>
              <input value={form.flinkVersion ?? ''} onChange={(event) => onFormChange((value) => ({ ...value, flinkVersion: event.target.value }))} className="h-9 w-full rounded-md border border-border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" placeholder="2.0.0" />
            </label>
            <label className="lg:col-span-6">
              <span className="mb-1.5 block text-xs font-medium text-slate-500">备注</span>
              <input value={form.description ?? ''} onChange={(event) => onFormChange((value) => ({ ...value, description: event.target.value }))} className="h-9 w-full rounded-md border border-border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" placeholder="开发、测试或生产环境" />
            </label>
            {createError ? <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 lg:col-span-6">{createError instanceof Error ? createError.message : '添加失败'}</div> : null}
            <div className="flex justify-end gap-2 lg:col-span-6">
              <Button onClick={() => setCreatingPage(false)} type="button">取消</Button>
              <Button disabled={creating} type="submit" variant="primary">{creating ? '添加中' : '保存集群'}</Button>
            </div>
          </form>
        </SettingsCard>
      </div>
    );
  }
  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader action={<Button onClick={() => setCreatingPage(true)} variant="primary">添加集群</Button>} description="维护作业运行集群、入口地址和版本信息。新增集群会直接写入后端。" title="集群配置" />
      <SettingsCard title="集群列表">
        <div className="p-5"><ClusterTable data={clusters} onEdit={setEditingCluster} /></div>
      </SettingsCard>
    </div>
  );
}

function UserManagementSettings() {
  const [creating, setCreating] = useState(false);
  const users = [
    ['Administrator', 'admin', 'ADMIN', '启用', '刚刚'],
    ['Operator', 'operator', 'OPERATOR', '启用', '未登录'],
    ['Viewer', 'viewer', 'VIEWER', '停用', '未登录'],
  ];
  if (creating) {
    return (
      <div className="max-w-5xl space-y-6">
        <SettingsSectionHeader action={<Button onClick={() => setCreating(false)}>返回列表</Button>} description="创建控制台用户并分配默认角色。" title="邀请用户" />
        <SettingsCard title="账号信息">
          <div className="grid gap-3 p-5 md:grid-cols-2">
            <Field label="用户名" placeholder="jane" />
            <Field label="邮箱" placeholder="jane@example.com" type="email" />
            <Field label="昵称" placeholder="Jane Ops" />
            <label>
              <span className="mb-1.5 block text-xs font-medium text-slate-500">默认角色</span>
              <select className="h-9 w-full rounded-md border border-border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15">
                <option>OPERATOR</option>
                <option>ADMIN</option>
                <option>VIEWER</option>
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2 px-5 py-4">
            <Button onClick={() => setCreating(false)}>取消</Button>
            <Button variant="primary">创建账号</Button>
          </div>
        </SettingsCard>
      </div>
    );
  }
  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader action={<Button onClick={() => setCreating(true)} variant="primary">邀请用户</Button>} description="管理控制台账号、角色分配和登录状态。" title="用户管理" />
      <SettingsCard title="账号列表">
        {users.map(([name, username, role, state, loginAt]) => (
          <div key={username} className="grid gap-3 px-5 py-4 md:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_auto] md:items-center">
            <div><div className="text-sm font-semibold text-slate-950">{name}</div><div className="text-xs text-slate-500">@{username}</div></div>
            <span className="text-sm text-slate-600">{role}</span>
            <Badge tone={state === '启用' ? 'success' : 'neutral'}>{state}</Badge>
            <span className="text-sm text-slate-500">{loginAt}</span>
            <Button>编辑</Button>
          </div>
        ))}
      </SettingsCard>
    </div>
  );
}

function PermissionSettings() {
  const rows = [
    ['ADMIN', true, true, true, true],
    ['OPERATOR', true, true, true, false],
    ['VIEWER', true, false, false, false],
  ] as const;
  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader action={<Button variant="primary">保存权限</Button>} description="按角色控制资源查看、作业发布、配置变更和用户管理权限。" title="权限管理" />
      <SettingsCard title="角色权限矩阵">
        <div className="grid grid-cols-5 gap-px bg-border text-sm">
          {['角色', '资源查看', '作业发布', '配置变更', '用户管理'].map((header) => <div key={header} className="bg-slate-50 px-4 py-3 font-semibold text-slate-600">{header}</div>)}
          {rows.flatMap(([role, read, deploy, config, users]) => [
            <div key={`${role}-role`} className="bg-white px-4 py-3 font-semibold text-slate-950">{role}</div>,
            <div key={`${role}-read`} className="bg-white px-4 py-3"><Toggle checked={read} /></div>,
            <div key={`${role}-deploy`} className="bg-white px-4 py-3"><Toggle checked={deploy} /></div>,
            <div key={`${role}-config`} className="bg-white px-4 py-3"><Toggle checked={config} /></div>,
            <div key={`${role}-users`} className="bg-white px-4 py-3"><Toggle checked={users} /></div>,
          ])}
        </div>
      </SettingsCard>
      <SettingsCard title="安全策略">
        <SettingsRow label="管理员二次确认" description="高风险操作需要管理员再次确认。"><Toggle checked /></SettingsRow>
        <SettingsRow label="最小权限默认值" description="新用户默认只授予查看权限。"><Toggle checked /></SettingsRow>
      </SettingsCard>
    </div>
  );
}

function GlobalSettings() {
  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader action={<Button variant="primary">保存更改</Button>} description="配置系统级默认值，影响新建资源和运维流程。" title="全局配置" />
      <SettingsCard title="运行默认值">
        <SettingsRow label="默认并行度" description="新建 Flink 作业未显式配置时采用的并行度。"><input className="h-9 w-28 rounded-md border border-border bg-white px-3 text-right text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" defaultValue="1" type="number" /></SettingsRow>
        <SettingsRow label="Savepoint 保留数量" description="每个作业保留最近的 Savepoint 记录数。"><input className="h-9 w-28 rounded-md border border-border bg-white px-3 text-right text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15" defaultValue="10" type="number" /></SettingsRow>
        <SettingsRow label="失败自动告警" description="作业失败或集群不可达时自动发送告警。"><Toggle checked /></SettingsRow>
      </SettingsCard>
      <SettingsCard title="系统安全">
        <SettingsRow label="Token 有效期" description="用户登录后访问令牌的默认有效时间。"><select className="h-9 w-36 rounded-md border border-border bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"><option>24 小时</option><option>8 小时</option><option>7 天</option></select></SettingsRow>
        <SettingsRow label="审计日志" description="记录登录、发布、配置变更和删除操作。"><Toggle checked /></SettingsRow>
      </SettingsCard>
    </div>
  );
}

function JobTable({ data, onEdit }: { data: FlinkJob[]; onEdit?: (row: FlinkJob) => void }) {
  const columns = useMemo<ColumnDef<FlinkJob>[]>(
    () => [
      { accessorKey: 'jobName', header: '作业名称' },
      { accessorKey: 'jobType', header: '类型' },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status}</Badge>,
      },
      { accessorKey: 'parallelism', header: '并行度' },
      { accessorKey: 'flinkJobId', header: 'Flink 作业 ID' },
      ...(onEdit
        ? [{
            id: 'actions',
            header: '操作',
            cell: ({ row }) => <Button onClick={() => onEdit(row.original)}>编辑</Button>,
          } satisfies ColumnDef<FlinkJob>]
        : []),
    ],
    [onEdit],
  );
  return <DataTable columns={columns} data={data} searchPlaceholder="搜索作业" />;
}

function ClusterTable({ data, onEdit }: { data: FlinkCluster[]; onEdit?: (row: FlinkCluster) => void }) {
  const columns = useMemo<ColumnDef<FlinkCluster>[]>(
    () => [
      { accessorKey: 'clusterName', header: '集群名称' },
      { accessorKey: 'clusterType', header: '部署类型' },
      { accessorKey: 'address', header: '服务地址 (JobManager)' },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status}</Badge>,
      },
      { accessorKey: 'flinkVersion', header: 'Flink 版本' },
      ...(onEdit
        ? [{
            id: 'actions',
            header: '操作',
            cell: ({ row }) => <Button onClick={() => onEdit(row.original)}>编辑</Button>,
          } satisfies ColumnDef<FlinkCluster>]
        : []),
    ],
    [onEdit],
  );
  return <DataTable columns={columns} data={data} searchPlaceholder="搜索集群" />;
}

function FlussTable({ data, onEdit }: { data: FlussTopic[]; onEdit?: (row: FlussTopic) => void }) {
  const columns = useMemo<ColumnDef<FlussTopic>[]>(
    () => [
      { accessorKey: 'topicName', header: '主题名称' },
      { accessorKey: 'bucketCount', header: '分区数量 (Buckets)' },
      { accessorKey: 'replicationFactor', header: '副本系数 (Replicas)' },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status ?? 'UNKNOWN'}</Badge>,
      },
      ...(onEdit
        ? [{
            id: 'actions',
            header: '操作',
            cell: ({ row }) => <Button onClick={() => onEdit(row.original)}>编辑</Button>,
          } satisfies ColumnDef<FlussTopic>]
        : []),
    ],
    [onEdit],
  );
  return <DataTable columns={columns} data={data} searchPlaceholder="搜索主题" />;
}

function PaimonTable({ data, onEdit }: { data: PaimonCatalog[]; onEdit?: (row: PaimonCatalog) => void }) {
  const columns = useMemo<ColumnDef<PaimonCatalog>[]>(
    () => [
      { accessorKey: 'catalogName', header: '目录名称' },
      { accessorKey: 'metastoreType', header: '元数据类型 (Metastore)' },
      { accessorKey: 'warehouse', header: '仓库路径 (Warehouse)' },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status ?? 'UNKNOWN'}</Badge>,
      },
      ...(onEdit
        ? [{
            id: 'actions',
            header: '操作',
            cell: ({ row }) => <Button onClick={() => onEdit(row.original)}>编辑</Button>,
          } satisfies ColumnDef<PaimonCatalog>]
        : []),
    ],
    [onEdit],
  );
  return <DataTable columns={columns} data={data} searchPlaceholder="搜索目录" />;
}
