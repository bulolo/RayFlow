import { JobsPanel } from '@/components/jobs-panel';

export default function FlinkJobsPage() {
  return (
    <main className="space-y-6 px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="border-b border-slate-200/50 pb-6">
        <h1 className="text-3xl font-extrabold tracking-normal text-slate-900 lg:text-4xl">Flink 作业</h1>
        <p className="mt-2 text-sm font-medium text-slate-500/90">提交作业、配置发布策略并监控运行状态。</p>
      </div>
      <JobsPanel />
    </main>
  );
}
