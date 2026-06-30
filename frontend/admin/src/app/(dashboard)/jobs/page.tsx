import { JobsPanel } from '@/components/jobs-panel';
import { PageHeader } from '@/components/page-header';

export default function FlinkJobsPage() {
  return (
    <main className="space-y-6 px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <PageHeader
        eyebrow="作业管理"
        title="Flink 作业"
        description="提交作业、配置发布策略并监控运行状态。"
      />
      <JobsPanel />
    </main>
  );
}
