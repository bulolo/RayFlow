import { OverviewDashboard } from '@/features/overview/components/overview-dashboard';

export default function OverviewPage() {
  return (
    <main className="min-h-0 overflow-y-auto px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="mb-6 flex flex-col gap-2 border-b border-border pb-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
              Console Overview
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">系统总览</h1>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">
            实时监控当前 Flink 集群的运行资源、作业负载分布、核心性能监控及重点调度任务。
          </p>
        </div>
      </div>
      <OverviewDashboard />
    </main>
  );
}
