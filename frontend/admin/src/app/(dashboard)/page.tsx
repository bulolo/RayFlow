import { OverviewPanel } from '@/components/overview-panel';
import { PageHeader } from '@/components/page-header';

export default function OverviewPage() {
  return (
    <main className="space-y-6 px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <PageHeader
        eyebrow="控制台"
        title="总览"
        description="实时流处理与湖仓一体控制台"
      />
      <OverviewPanel />
    </main>
  );
}
