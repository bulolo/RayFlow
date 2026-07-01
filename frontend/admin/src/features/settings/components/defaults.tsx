import { Button, Toggle } from '@/components/ui';
import { SectionCard, SectionHeader, SectionRow } from '@/features/settings/components/sections';

export function DefaultSettings() {
  return (
    <div className="w-full space-y-6">
      <SectionHeader
        action={<Button variant="primary" className="h-9 px-4 text-xs font-bold shadow-sm">保存更改</Button>}
        description="配置系统级默认值，影响创建资源和运维流程。"
        title="默认设置"
      />
      <SectionCard title="运行默认值">
        <SectionRow label="默认并行度" description="创建 Flink 作业未显式配置时采用的并行度。">
          <input className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-3 text-right text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" defaultValue="1" type="number" />
        </SectionRow>
        <SectionRow label="Savepoint 保留数量" description="每个作业保留最近的 Savepoint 记录数。">
          <input className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-3 text-right text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" defaultValue="10" type="number" />
        </SectionRow>
        <SectionRow label="失败自动告警" description="作业失败或集群不可达时自动发送告警。">
          <Toggle checked />
        </SectionRow>
      </SectionCard>
    </div>
  );
}
