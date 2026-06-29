import { OverviewPanel } from '@/components/overview-panel';

export default function OverviewPage() {
  return (
    <main className="space-y-6 px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="border-b border-slate-200/50 pb-6">
        <h1 className="text-3xl font-extrabold tracking-normal text-slate-900 lg:text-4xl">总览</h1>
        <p className="mt-2 text-sm font-medium text-slate-500/90">实时流处理与湖仓一体控制台</p>
      </div>
      <OverviewPanel />
    </main>
  );
}
