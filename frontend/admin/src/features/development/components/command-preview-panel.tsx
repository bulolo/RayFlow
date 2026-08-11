'use client';

import { Check, Copy } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { FlinkJobRequest } from '@/shared/api';
import { useListFlinkJarResources } from '@/shared/api';
import { LARGE_PAGE_PARAMS } from '@/shared/api/pagination';
import { Button } from '@/components/ui';
import {
  buildFlinkRunCommand,
  buildSqlGatewayCommand,
  parseFlinkConfigObject,
} from '@/features/development/lib/job-command-preview';
import { runtimeModeLabel, submitTypeLabel } from '@/shared/domain/job-labels';
import { InfoRow } from '@/features/development/components/job-editor-shared';
import { useAuthStore } from '@/stores/auth-store';

function commandLineClass(line: string) {
  if (!line.trim()) return 'block h-5';
  if (line.startsWith('# 1.') || line.startsWith('# 2.') || line.startsWith('# 3.') || line.startsWith('# 4.')) {
    return 'block text-sky-300';
  }
  if (line.startsWith('#')) {
    return 'block text-slate-500';
  }
  if (line.startsWith('本作业示例：')) {
    return 'block pl-3 text-slate-400';
  }
  if (line.startsWith('ADD JAR')) {
    return 'block text-emerald-300';
  }
  if (line.startsWith('SET ')) {
    return 'block text-violet-300';
  }
  if (line.startsWith('替换变量')) {
    return 'block text-amber-300';
  }
  if (line.startsWith('提交前置') || line.startsWith('提交 INSERT') || line.startsWith('合并提交')) {
    return 'block text-cyan-300';
  }
  if (line.startsWith('OPEN SESSION') || line.startsWith('CLOSE SESSION')) {
    return 'block text-fuchsia-300';
  }
  return 'block text-slate-100';
}

export function CommandPreviewPanel({ draft }: { draft: FlinkJobRequest }) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const [copied, setCopied] = useState(false);
  const jarResources = useListFlinkJarResources(LARGE_PAGE_PARAMS, { query: { enabled: hasToken, refetchOnMount: 'always' } });
  const dependencyIds = useMemo(
    () => new Set((draft.dependencyRefs ?? '').split(',').map((value) => Number(value.trim())).filter(Boolean)),
    [draft.dependencyRefs],
  );
  const dependencyUris = useMemo(
    () => (jarResources.data?.list ?? [])
      .filter((resource) => resource.id && dependencyIds.has(resource.id) && resource.storageUri)
      .map((resource) => resource.storageUri as string),
    [dependencyIds, jarResources.data?.list],
  );
  const dependencies = useMemo(
    () => (jarResources.data?.list ?? [])
      .filter((resource) => resource.id && dependencyIds.has(resource.id)),
    [dependencyIds, jarResources.data?.list],
  );
  const flinkConfigState = useMemo(() => parseFlinkConfigObject(draft.flinkConfig), [draft.flinkConfig]);
  const command = useMemo(() => {
    if (draft.jobType === 'SQL' && draft.submitType === 'SQL_GATEWAY') {
      return buildSqlGatewayCommand(draft, dependencies);
    }
    return buildFlinkRunCommand(draft, dependencyUris, flinkConfigState.config);
  }, [dependencies, dependencyUris, draft, flinkConfigState.config]);
  const commandType = draft.jobType === 'SQL' && draft.submitType === 'SQL_GATEWAY'
    ? 'SQL Gateway REST 提交'
    : 'Flink CLI 提交';

  async function copyCommand() {
    await navigator.clipboard.writeText(command);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  }

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="mb-3 border-b border-border-subtle pb-2">
        <div className="text-xs font-bold text-muted-foreground">提交命令预览</div>
      </div>
      <div className="space-y-3">
        <div className="rounded-lg border border-border bg-zinc-50 px-3 py-2 text-xs font-medium text-muted-foreground">
          <InfoRow label="提交形态" value={commandType} />
          <InfoRow label="作业类型" value={draft.jobType || '-'} />
          <InfoRow label="运行模式" value={draft.jobType === 'SQL' || draft.jobType === 'JAR' ? runtimeModeLabel(draft.runtimeMode || 'STREAMING', 'long') : '-'} />
          <InfoRow label="提交通道" value={submitTypeLabel(draft.submitType)} />
          <InfoRow label="依赖 JAR" value={dependencies.length ? `${dependencies.length} 个` : '无'} />
        </div>
        {flinkConfigState.invalid ? (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
            当前 Flink 配置不是合法 JSON 对象，命令预览已暂时忽略 `-D` 配置。
          </div>
        ) : null}
        {draft.jobType === 'SQL' && draft.submitType === 'SQL_GATEWAY' ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold leading-5 text-amber-700">
            SQL Gateway 不是 `flink run` 提交模型；预览已按后端真实顺序展开：打开会话、ADD JAR、SET pipeline.name、前置语句、DML。
          </div>
        ) : null}
        <div className="relative">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="absolute right-2 top-2 z-10 h-7 bg-white/95 px-2 text-[11px] shadow-sm hover:bg-white"
            onClick={() => void copyCommand()}
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? '已复制' : '复制完整命令'}
          </Button>
          <pre className="max-h-[420px] overflow-auto rounded-lg border border-slate-900 bg-slate-950 p-3 pr-32 text-[11px] font-semibold leading-5 text-slate-100">
            <code>
              {command.split('\n').map((line, index) => (
                <span key={`${index}-${line}`} className={commandLineClass(line)}>
                  {line || ' '}
                </span>
              ))}
            </code>
          </pre>
        </div>
      </div>
    </div>
  );
}
