import { FlussPanel } from '@/components/fluss-panel';

export default function FlussTopicsPage() {
  return (
    <main className="space-y-6 px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="border-b border-slate-200/50 pb-6">
        <h1 className="text-3xl font-extrabold tracking-normal text-slate-900 lg:text-4xl">Fluss 主题</h1>
        <p className="mt-2 text-sm font-medium text-slate-500/90">创建 Topic、配置分区副本和数据保留策略。</p>
      </div>
      <FlussPanel />
    </main>
  );
}
