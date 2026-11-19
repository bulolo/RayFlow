'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { Button, SectionCard, SectionHeader, SectionRow, Toggle } from '@/components/ui';
import {
  getGetSystemDefaultsQueryKey,
  type SystemDefaultsRequest,
  useGetSystemDefaults,
  useUpdateSystemDefaults,
} from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';

type DefaultsDraft = {
  previewParallelism: number;
  previewTimeoutSeconds: number;
  defaultParallelism: number;
  checkpointRetention: number;
  checkpointHistoryRetention: number;
  jobExecutionRetention: number;
  jobVersionRetention: number;
  workflowVersionRetention: number;
  savepointRetention: number;
  blockFlinkSqlDropTable: boolean;
};

const fallbackDefaults: DefaultsDraft = {
  previewParallelism: 1,
  previewTimeoutSeconds: 60,
  defaultParallelism: 1,
  checkpointRetention: 10,
  checkpointHistoryRetention: 10,
  jobExecutionRetention: 10,
  jobVersionRetention: 5,
  workflowVersionRetention: 5,
  savepointRetention: 5,
  blockFlinkSqlDropTable: false,
};

function normalizeNumber(value: number | undefined, fallback: number) {
  return Number.isFinite(value) && value && value > 0 ? Math.floor(value) : fallback;
}

function toDefaults(source?: SystemDefaultsRequest): DefaultsDraft {
  return {
    previewParallelism: normalizeNumber(source?.previewParallelism, 1),
    previewTimeoutSeconds: normalizeNumber(source?.previewTimeoutSeconds, 60),
    defaultParallelism: normalizeNumber(source?.defaultParallelism, fallbackDefaults.defaultParallelism),
    checkpointRetention: normalizeNumber(source?.checkpointRetention, fallbackDefaults.checkpointRetention),
    checkpointHistoryRetention: normalizeNumber(source?.checkpointHistoryRetention, fallbackDefaults.checkpointHistoryRetention),
    jobExecutionRetention: normalizeNumber(source?.jobExecutionRetention, fallbackDefaults.jobExecutionRetention),
    jobVersionRetention: normalizeNumber(source?.jobVersionRetention, fallbackDefaults.jobVersionRetention),
    workflowVersionRetention: normalizeNumber(source?.workflowVersionRetention, fallbackDefaults.workflowVersionRetention),
    savepointRetention: normalizeNumber(source?.savepointRetention, fallbackDefaults.savepointRetention),
    blockFlinkSqlDropTable: source?.blockFlinkSqlDropTable ?? false,
  };
}

export function DefaultSettings() {
  const queryClient = useQueryClient();
  const defaults = useGetSystemDefaults({ query: { refetchOnWindowFocus: false } });
  const updateDefaults = useUpdateSystemDefaults();
  const [draft, setDraft] = useState<DefaultsDraft | null>(null);
  const current = draft ?? toDefaults(defaults.data);

  function setNumber(key: Exclude<keyof DefaultsDraft, 'blockFlinkSqlDropTable'>, value: string) {
    setDraft((current) => ({
      ...(current ?? toDefaults(defaults.data)),
      [key]: normalizeNumber(Number(value), fallbackDefaults[key]),
    }));
  }

  async function handleSave() {
    if (current.previewParallelism > 1024 || current.previewTimeoutSeconds > 1800) {
      toast.error('预览并行度范围为 1～1024，超时范围为 1～1800 秒');
      return;
    }
    if (current.checkpointHistoryRetention > current.checkpointRetention) {
      toast.error('Checkpoint 元数据保留数量不能大于 Flink Checkpoint 保留数量');
      return;
    }
    try {
      const saved = await updateDefaults.mutateAsync({ data: current });
      setDraft(toDefaults(saved));
      await queryClient.invalidateQueries({ queryKey: getGetSystemDefaultsQueryKey() });
      toast.success('默认设置已保存');
    } catch (error) {
      toast.error(getErrorMessage(error, '保存默认设置失败'));
    }
  }

  const saving = updateDefaults.isPending;
  const loading = defaults.isLoading;

  return (
    <div className="w-full space-y-6">
      <SectionHeader
        action={<Button variant="primary" onClick={() => void handleSave()} disabled={saving || loading}>{saving ? '保存中...' : '保存更改'}</Button>}
        description="配置系统级默认值，影响创建资源和运维流程。"
        title="默认设置"
      />
      <SectionCard title="Flink 作业运行默认值">
        <SectionRow label="Flink 默认并行度" description="创建 Flink 作业且未显式配置并行度时采用。">
          <NumberInput value={current.defaultParallelism} onChange={(value) => setNumber('defaultParallelism', value)} disabled={loading || saving} />
        </SectionRow>
        <SectionRow label="Flink Checkpoint 保留数量" description="作业未显式配置时，作为 state.checkpoints.num-retained 的默认值；修改后需重新启动作业生效。">
          <NumberInput value={current.checkpointRetention} onChange={(value) => setNumber('checkpointRetention', value)} disabled={loading || saving} />
        </SectionRow>
      </SectionCard>
      <SectionCard title="SQL 调试预览默认值">
        <SectionRow label="默认预览并行度" description="调试预览时自动填入，可在启动前临时修改；范围 1～1024。">
          <NumberInput value={current.previewParallelism} onChange={(value) => setNumber('previewParallelism', value)} disabled={loading || saving} />
        </SectionRow>
        <SectionRow label="默认预览超时（秒）" description="批处理预览等待结果的最长时间，超时后取消预览；范围 1～1800 秒。">
          <NumberInput value={current.previewTimeoutSeconds} onChange={(value) => setNumber('previewTimeoutSeconds', value)} disabled={loading || saving} />
        </SectionRow>
      </SectionCard>
      <SectionCard title="Flink SQL 保存与发布校验">
        <SectionRow
          label="保存和发布时拦截未注释的 DROP TABLE"
          description="开启后，新建、保存 Flink SQL 作业或发布版本时，包含未注释 DROP TABLE 的 SQL 将被拒绝；注释中的示例不受影响。不会拦截已保存作业的运行，也不影响 Paimon Catalog 中手动删除表。"
        >
          <Toggle
            checked={current.blockFlinkSqlDropTable}
            disabled={loading || saving}
            onChange={(checked) => setDraft((value) => ({
              ...(value ?? toDefaults(defaults.data)),
              blockFlinkSqlDropTable: checked,
            }))}
          />
        </SectionRow>
      </SectionCard>
      <SectionCard title="Flink 作业历史保留">
        <SectionRow label="Savepoint 记录保留数量" description="每个 Flink 作业保留最近的 Savepoint 记录数。">
          <NumberInput value={current.savepointRetention} onChange={(value) => setNumber('savepointRetention', value)} disabled={loading || saving} />
        </SectionRow>
        <SectionRow label="Checkpoint 元数据保留数量" description="每个 Flink 作业在平台数据库中保留最近的 Checkpoint 记录数，不能大于 Flink 运行时保留数量，确保保留记录仍有机会用于恢复。">
          <NumberInput value={current.checkpointHistoryRetention} onChange={(value) => setNumber('checkpointHistoryRetention', value)} disabled={loading || saving} />
        </SectionRow>
        <SectionRow label="发布版本保留数量" description="每个 Flink 作业保留最近发布的版本快照；K8s Application 版本会同步尝试清理对应镜像。">
          <NumberInput value={current.jobVersionRetention} onChange={(value) => setNumber('jobVersionRetention', value)} disabled={loading || saving} />
        </SectionRow>
        <SectionRow label="执行记录保留数量" description="每个 Flink 作业保留最近的运行草稿和运行发布版本记录。">
          <NumberInput value={current.jobExecutionRetention} onChange={(value) => setNumber('jobExecutionRetention', value)} disabled={loading || saving} />
        </SectionRow>
      </SectionCard>
      <SectionCard title="调度工作流历史保留">
        <SectionRow label="发布版本保留数量" description="每个调度工作流保留最近发布的版本快照；正在运行的旧版本会保留到运行结束。">
          <NumberInput value={current.workflowVersionRetention} onChange={(value) => setNumber('workflowVersionRetention', value)} disabled={loading || saving} />
        </SectionRow>
      </SectionCard>
      <p className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm leading-6 text-sky-900">
        保存默认设置只更新保留阈值，不会立即清理历史数据。新阈值会在后续发布版本、运行作业、创建 Savepoint 或刷新 Checkpoint 元数据时生效；减少数量后，这些操作可能清理超出数量的记录。
      </p>
    </div>
  );
}

function NumberInput({
  disabled,
  onChange,
  value,
}: {
  disabled?: boolean;
  onChange: (value: string) => void;
  value: number;
}) {
  return (
    <input
      className="h-9 w-28 rounded-lg border border-border bg-white px-3 text-right text-sm outline-none transition duration-200 focus:border-primary focus:ring-2 focus:ring-primary/15 disabled:opacity-50"
      disabled={disabled}
      min={1}
      onChange={(event) => onChange(event.target.value)}
      type="number"
      value={value}
    />
  );
}
