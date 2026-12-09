'use client';

import { Tooltip } from '@/components/ui';
import { Clock, HelpCircle, ShieldAlert, Sliders, Trash2 } from 'lucide-react';
import { Badge, Button, Modal, Select, Field, Textarea } from '@/components/ui';
import type { NotificationChannelResponse } from '@/shared/api';
import type { AtomicSchedulerJob } from '@/features/scheduler/api-adapters';
import { DEFAULT_WORKFLOW_ALERT_RULE, WORKFLOW_ALERT_EVENTS } from '@/features/scheduler/types';
import type { Workflow, WorkflowNode } from '@/features/scheduler/types';
import { SchedulerRunVersionBadge } from '@/features/scheduler/components/scheduler-run-version-badge';
import { jobTypeLabel } from '@/shared/domain/job-labels';

const CRON_PRESETS = [
  { cron: '', label: '手动运行', period: '' },
  { cron: '0 0/5 * * * ?', label: '每 5 分钟', period: '每5分钟' },
  { cron: '0 0/15 * * * ?', label: '每 15 分钟', period: '每15分钟' },
  { cron: '0 0 * * * ?', label: '每小时', period: '每小时' },
  { cron: '0 0 1 * * ?', label: '每天 01:00', period: '每天 01:00' },
  { cron: '0 0 9 ? * MON-FRI', label: '工作日 09:00', period: '工作日 09:00' },
  { cron: '0 0 4 1 * ?', label: '每月 1 日 04:00', period: '每月1号 04:00' },
  { cron: '0 59 23 L * ?', label: '每月末 23:59', period: '每月末 23:59' },
];

function parseCronField(field: string, min: number, max: number, aliases?: Record<string, number>) {
  const normalized = field.trim().toUpperCase();
  if (!normalized || normalized === '*' || normalized === '?') {
    return new Set(Array.from({ length: max - min + 1 }, (_, index) => min + index));
  }

  const values = new Set<number>();
  for (const part of normalized.split(',')) {
    const [rangePart, stepPart] = part.split('/');
    const step = stepPart ? Number(stepPart) : 1;
    if (!Number.isInteger(step) || step < 1) return null;

    const resolve = (value: string) => aliases?.[value] ?? Number(value);
    const [startRaw, endRaw] = rangePart === '*' || rangePart === '?' ? [String(min), String(max)] : rangePart.split('-');
    const start = resolve(startRaw);
    const end = endRaw ? resolve(endRaw) : start;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < min || end > max || start > end) return null;

    for (let value = start; value <= end; value += step) {
      values.add(value);
    }
  }

  return values.size ? values : null;
}

function formatDateTime(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function alertRuleSet(rule?: string) {
  const source = rule?.trim() ? rule : DEFAULT_WORKFLOW_ALERT_RULE;
  return new Set(source.split(',').map((item) => item.trim()).filter(Boolean));
}

function toggleAlertRule(rule: string | undefined, eventKey: string) {
  const next = alertRuleSet(rule);
  if (next.has(eventKey)) {
    next.delete(eventKey);
  } else {
    next.add(eventKey);
  }
  return WORKFLOW_ALERT_EVENTS.map((event) => event.key).filter((key) => next.has(key)).join(',');
}

function nextCronRunTimes(cron: string, count = 5) {
  const fields = cron.trim().split(/\s+/).filter(Boolean);
  if (fields.length === 0) return { times: [] as Date[] };
  const parts = fields.length === 5
    ? ['0', ...fields]
    : fields.length === 7 && (fields[6] === '*' || fields[6] === '?')
      ? fields.slice(0, 6)
      : fields;
  if (parts.length !== 6) return { error: '请输入 5 段、6 段或 7 段 Cron 表达式', times: [] as Date[] };

  const [secondField, minuteField, hourField, dayField, monthField, weekField] = parts;
  const seconds = parseCronField(secondField, 0, 59);
  const minutes = parseCronField(minuteField, 0, 59);
  const hours = parseCronField(hourField, 0, 23);
  const lastDayOfMonth = dayField === 'L';
  const days = lastDayOfMonth ? null : parseCronField(dayField, 1, 31);
  const months = parseCronField(monthField, 1, 12, {
    APR: 4, AUG: 8, DEC: 12, FEB: 2, JAN: 1, JUL: 7, JUN: 6, MAR: 3, MAY: 5, NOV: 11, OCT: 10, SEP: 9,
  });
  const weeks = parseCronField(weekField, 0, 7, {
    FRI: 5, MON: 1, SAT: 6, SUN: 0, THU: 4, TUE: 2, WED: 3,
  });

  if (!seconds || !minutes || !hours || (!lastDayOfMonth && !days) || !months || !weeks) {
    return { error: 'Cron 表达式格式暂不支持', times: [] as Date[] };
  }

  const sortedSeconds = Array.from(seconds).sort((a, b) => a - b);
  const result: Date[] = [];
  const now = new Date();
  const cursor = new Date(now);
  cursor.setSeconds(0, 0);
  if (!lastDayOfMonth) cursor.setMinutes(cursor.getMinutes() + 1);

  const maxMinutes = 60 * 24 * 366 * 3;
  for (let index = 0; index < maxMinutes && result.length < count; index += 1) {
    const quartzDay = cursor.getDay() === 0 ? 7 : cursor.getDay();
    const weekMatch = weeks.has(cursor.getDay()) || weeks.has(quartzDay);
    if (months.has(cursor.getMonth() + 1) && weekMatch && hours.has(cursor.getHours()) && minutes.has(cursor.getMinutes()) && (
      lastDayOfMonth
        ? cursor.getDate() === new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()
        : days?.has(cursor.getDate())
    )) {
      for (const second of sortedSeconds) {
        const candidate = new Date(cursor);
        candidate.setSeconds(second, 0);
        if (candidate > now) result.push(candidate);
        if (result.length >= count) break;
      }
    }
    cursor.setMinutes(cursor.getMinutes() + 1);
  }

  return result.length ? { times: result } : { error: '未来 3 年内没有匹配的运行时间', times: [] as Date[] };
}

export function WorkflowConfigModal({
  mode,
  open,
  workflow,
  channelsList,
  onWorkflowChange,
  onClose,
  onSave,
}: {
  mode: 'schedule' | 'runtime';
  open: boolean;
  workflow: Workflow | null;
  channelsList: NotificationChannelResponse[];
  onWorkflowChange: (workflow: Workflow) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  if (!open || !workflow) return null;
  const cronPreview = nextCronRunTimes(workflow.cron);
  const canSave = mode === 'runtime' || Boolean(workflow.name.trim() && !cronPreview.error);
  const selectedAlertRules = alertRuleSet(workflow.alertRule);

  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title={mode === 'schedule' ? '工作流调度设置' : '工作流运行配置'}
      titleExtra={<Badge tone="neutral" className="text-xs font-bold">工作流 ID {workflow.id}</Badge>}
      submitLabel={mode === 'schedule' ? '保存并生效' : '保存到草稿'}
      onSubmit={onSave}
      submitDisabled={!canSave}
      size="xl"
      bodyClassName="p-6"
    >
      <div className="space-y-4">
        {mode === 'schedule' ? (
          <>
          <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">本页设置保存后立即生效，无需重新发布工作流版本；已运行的实例不受影响。</div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="工作流名称" value={workflow.name} onChange={(event) => onWorkflowChange({ ...workflow, name: event.target.value })} required error={!workflow.name.trim() ? '请输入工作流名称' : undefined} />
            <Field label="周期描述" value={workflow.period} onChange={(event) => onWorkflowChange({ ...workflow, period: event.target.value })} placeholder="e.g. 每天 01:00" />
          </div>
          <Field
            label="标签"
            value={workflow.tags}
            maxLength={512}
            onChange={(event) => onWorkflowChange({ ...workflow, tags: event.target.value })}
            placeholder="多个标签用逗号分隔，例如：每日,核心链路"
          />

          <div className="border-t border-border-subtle pt-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <Clock className="h-4 w-4 text-primary" />
                定时计划
              </span>
              <Badge tone="success" className="text-[10px] font-bold">保存后生效</Badge>
            </div>

            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_220px]">
              <Field
                label="Cron 表达式"
                value={workflow.cron}
                onChange={(event) => onWorkflowChange({ ...workflow, cron: event.target.value })}
                className="font-mono font-bold"
                error={cronPreview.error}
                placeholder="留空表示仅手动运行"
              />
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">定时状态</span>
                <div className="grid h-10 grid-cols-2 overflow-hidden rounded-md border border-border bg-white p-0.5">
                  {[
                    { label: '启用', value: 'ACTIVE' },
                    { label: '暂停', value: 'PAUSED' },
                  ].map((option) => {
                    const selected = workflow.status === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => onWorkflowChange({ ...workflow, status: option.value as Workflow['status'] })}
                        className={`rounded px-3 text-xs font-bold transition-colors ${
                          selected ? 'bg-primary text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-700'
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="mr-1 text-xs font-semibold text-muted-foreground">快捷选择</span>
              {CRON_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => onWorkflowChange({ ...workflow, cron: preset.cron, period: preset.period, status: preset.cron ? workflow.status : 'PAUSED' })}
                  className={`h-7 rounded-md border px-2.5 text-xs font-semibold transition-colors ${
                    workflow.cron === preset.cron ? 'border-primary/30 bg-primary/10 text-primary' : 'border-border bg-white text-slate-500 hover:border-primary/30 hover:text-primary'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="mt-3 rounded-lg border border-border-subtle bg-slate-50/70 p-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-foreground">Cron 预览时间</span>
                <span className="truncate font-mono text-[11px] font-semibold text-slate-400">{workflow.cron || '-'}</span>
              </div>
              <p className="mb-2 text-[11px] leading-relaxed text-muted-foreground">
                调度按工作流时区 {workflow.timezone || '（服务端默认）'} 计算；下方预览使用浏览器本地时区，时区不同时以工作流时区为准。
              </p>
              {!workflow.cron.trim() ? (
                <div className="text-xs font-medium text-slate-500">当前为手动运行工作流；列表和编排页仍可手动运行发布版本或草稿。</div>
              ) : cronPreview.error ? (
                <div className="text-xs font-medium text-rose-600">{cronPreview.error}</div>
              ) : (
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {cronPreview.times.map((time, index) => (
                    <div key={time.getTime()} className="flex items-center gap-2 rounded-md bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 ring-1 ring-border-subtle">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-primary/8 text-[10px] font-bold text-primary">{index + 1}</span>
                      <span className="font-mono">{formatDateTime(time)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <Textarea label="工作流描述" value={workflow.description} onChange={(event) => onWorkflowChange({ ...workflow, description: event.target.value })} rows={2} />
          </>
        ) : (
          <>
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">保存后更新当前草稿；“运行草稿”立即采用这些设置，定时运行和“运行发布版本”在发布新版本后采用。</div>
          <div className="mt-2 border-t border-border-subtle pt-4">
            <div className="mb-3 flex items-center gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <ShieldAlert className="h-4 w-4 text-primary" />
                工作流控制与容错策略
              </span>
              <Badge tone="warning" className="text-[10px] font-bold">发布后生效</Badge>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <Tooltip asChild content="重复提交同一工作流时，如何处理两个相同的运行实例"><span className="mb-1.5 flex cursor-help items-center gap-1 text-xs font-semibold text-muted-foreground">
                  并发运行策略
                  <HelpCircle className="h-3.5 w-3.5 text-muted-foreground/60" />
                </span></Tooltip>
                <Select
                  value={workflow.concurrentPolicy}
                  onValueChange={(value) => onWorkflowChange({ ...workflow, concurrentPolicy: value as Workflow['concurrentPolicy'] })}
                  options={[
                    { label: '禁止并发 (排队等待上一个结束)', value: 'SERIAL_RUNS' },
                    { label: '允许并发 (多个实例同时运行)', value: 'CONCURRENT' },
                  ]}
                />
              </div>

              <div>
                <span className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-muted-foreground">执行拓扑模式</span>
                <Select
                  value={workflow.executionMode}
                  onValueChange={(value) => onWorkflowChange({ ...workflow, executionMode: value as Workflow['executionMode'] })}
                  options={[
                    { label: '拓扑模式 (满足依赖的节点并行起)', value: 'TOPOLOGY' },
                    { label: '强串行模式 (按节点ID绝对依次执行)', value: 'SERIAL_QUEUE' },
                  ]}
                />
              </div>
            </div>

            <div className="mt-3">
              <Tooltip asChild content="若前置有任务运行失败，后续任务如何流转"><span className="mb-1.5 flex cursor-help items-center gap-1 text-xs font-semibold text-muted-foreground">
                全局上游失败策略
                <HelpCircle className="h-3.5 w-3.5 text-muted-foreground/60" />
              </span></Tooltip>
              <Select
                value={workflow.failureStrategy}
                onValueChange={(value) => onWorkflowChange({ ...workflow, failureStrategy: value as Workflow['failureStrategy'] })}
                options={[
                  { label: '强行阻断 (BLOCK_ALL - 默认安全策略)', value: 'BLOCK_ALL' },
                  { label: '忽略失败继续 (CONTINUE_NEXT - 顺延起下一个)', value: 'CONTINUE_NEXT' },
                ]}
              />
            </div>

            <div className="mt-3">
              <span className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-muted-foreground">工作流告警渠道</span>
              <Select
                value={String(workflow.alertChannelId ?? '')}
                onValueChange={(value) => onWorkflowChange({ ...workflow, alertChannelId: value ? Number(value) : undefined })}
                options={[
                  { label: '-- 不绑定告警渠道 --', value: '' },
                  ...channelsList.map((channel) => ({
                    label: `${channel.name} (${channel.type === 'wecom' ? '企业微信' : channel.type === 'dingtalk' ? '钉钉' : channel.type === 'feishu' ? '飞书' : channel.type === 'inapp' ? '站内信' : 'Webhook'})`,
                    value: String(channel.id ?? ''),
                  })),
                ]}
              />
            </div>

            <div className="mt-3">
              <span className="mb-2 flex items-center gap-1 text-xs font-semibold text-muted-foreground">工作流告警策略</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {WORKFLOW_ALERT_EVENTS.map((event) => {
                  const selected = selectedAlertRules.has(event.key);
                  return (
                    <button
                      key={event.key}
                      type="button"
                      onClick={() => onWorkflowChange({ ...workflow, alertRule: toggleAlertRule(workflow.alertRule, event.key) })}
                      className={`h-9 rounded-md border px-2 text-xs font-semibold transition-colors ${
                        selected
                          ? 'border-primary/30 bg-primary/10 text-primary'
                          : 'border-border bg-white text-slate-500 hover:border-primary/30 hover:text-primary'
                      }`}
                    >
                      {event.label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">策略作用于整个工作流；节点只配置执行行为，通知由工作流统一发送。</p>
            </div>
          </div>

          <div className="mt-2 border-t border-border-subtle pt-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-foreground">
                  <Sliders className="h-4 w-4 shrink-0 text-primary" />
                  <span className="truncate">工作流全局上下文参数</span>
                </span>
                <Badge tone="warning" className="shrink-0 text-[10px] font-bold">发布后生效</Badge>
              </div>
              <Button
                onClick={() => onWorkflowChange({ ...workflow, variables: [...workflow.variables, { key: `param_${Date.now().toString().slice(-4)}`, value: '' }] })}
                variant="secondary"
                size="sm"
              >
                + 添加参数
              </Button>
            </div>

            {workflow.variables.length === 0 ? (
              <div className="py-2 text-center text-xs italic text-muted-foreground">未定义全局参数；Flink SQL、DB SQL 和 JAR 参数可通过 {'${变量名}'} 引用。</div>
            ) : (
              <div className="max-h-[120px] space-y-2 overflow-y-auto pr-1">
                {workflow.variables.map((variable, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={variable.key}
                      onChange={(event) => {
                        const variables = [...workflow.variables];
                        variables[index].key = event.target.value;
                        onWorkflowChange({ ...workflow, variables });
                      }}
                      placeholder="键名 (e.g. dt)"
                      className="h-8 flex-1 rounded-lg border border-border bg-white px-2 text-xs font-bold text-foreground outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/10"
                    />
                    <span className="text-xs text-muted-foreground/60">=</span>
                    <input
                      type="text"
                      value={variable.value}
                      onChange={(event) => {
                        const variables = [...workflow.variables];
                        variables[index].value = event.target.value;
                        onWorkflowChange({ ...workflow, variables });
                      }}
                      placeholder="键值 (e.g. ${yyyy-MM-dd})"
                      className="h-8 flex-1 rounded-lg border border-border bg-white px-2 text-xs text-foreground outline-none transition-all focus:border-primary focus:ring-2 focus:ring-primary/10"
                    />
                    <Tooltip asChild content="删除参数"><button
                      onClick={() => onWorkflowChange({ ...workflow, variables: workflow.variables.filter((_, currentIndex) => currentIndex !== index) })}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground/60 transition-colors hover:bg-rose-50/50 hover:text-rose-500"

                    >
                      <Trash2 className="h-4 w-4" />
                    </button></Tooltip>
                  </div>
                ))}
              </div>
            )}
          </div>
          </>
        )}
      </div>
    </Modal>
  );
}

export function NodeConfigModal({
  atomicJobs,
  jobKeyword,
  jobsLoading = false,
  node,
  onClose,
  onJobSearchChange,
  onNodeChange,
  onSave,
  open,
  saving = false,
}: {
  atomicJobs: AtomicSchedulerJob[];
  jobKeyword: string;
  jobsLoading?: boolean;
  node: WorkflowNode | null;
  onClose: () => void;
  onJobSearchChange: (value: string) => void;
  onNodeChange: (node: WorkflowNode) => void;
  onSave: () => void | Promise<void>;
  open: boolean;
  saving?: boolean;
}) {
  if (!open || !node) return null;

  const compatibleJobs = atomicJobs.filter((job) => node.nodeType === 'SHELL'
    ? job.type === 'SHELL'
    : node.nodeType === 'DB_SQL'
      ? job.type === 'DB_SQL'
      : job.type === 'SQL' || job.type === 'JAR');
  const selectedJob = compatibleJobs.find((job) => job.id === node.jobId);
  const isStreamingFlinkNode = node.nodeType === 'FLINK'
    && (selectedJob?.runtimeMode ?? node.jobRuntimeMode) === 'STREAMING';
  const jobOptions = [
    ...(selectedJob
      ? []
      : [{
          label: `${node.jobName} (${jobTypeLabel(node.type)})`,
          value: String(node.jobId),
        }]),
    ...compatibleJobs.map((job) => ({
      label: `${job.name} (${jobTypeLabel(job.type)})`,
      value: String(job.id),
    })),
  ];

  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title="节点运行策略配置"
      titleExtra={(
        <Tooltip asChild content={`节点标识: ${node.id}`}>
          <Badge tone="info" className="shrink-0 text-xs font-bold">{node.nodeType === 'SHELL' ? 'Shell 作业' : node.nodeType === 'DB_SQL' ? 'DB SQL 作业' : `作业 ID: ${node.jobId || '-'}`}</Badge>
        </Tooltip>
      )}
      submitLabel={saving ? '保存中' : '保存配置'}
      onSubmit={onSave}
      disabled={saving}
      size="narrow"
      bodyClassName="p-6"
    >
      <div className="space-y-4">
        {node.nodeType === 'SHELL' ? (
          <>
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">绑定 Shell 作业</span>
              <Select
                value={node.jobId ? String(node.jobId) : ''}
                onValueChange={(value) => {
                  const nextJob = compatibleJobs.find((job) => String(job.id) === value);
                  if (!nextJob) return;
                  onNodeChange({
                    ...node,
                    jobId: nextJob.id,
                    serverConnectionId: nextJob.serverConnectionId,
                    serverConnectionName: nextJob.serverConnectionName,
                    jobRuntimeMode: nextJob.runtimeMode,
                    jobPublishStatus: nextJob.publishStatus,
                    jobLatestVersion: nextJob.latestVersion,
                    jobName: nextJob.name,
                    jobDescription: nextJob.desc,
                    type: 'SHELL',
                  });
                }}
                options={jobOptions}
                placeholder="请选择已发布 Shell 作业"
                searchValue={jobKeyword}
                onSearchChange={onJobSearchChange}
                searchPlaceholder="搜索 Shell 作业名称、描述或 ID"
                loading={jobsLoading}
                emptyText="暂无 Shell 作业，请先到开发运维创建并发布"
              />
            </div>
            <SchedulerRunVersionBadge
              className="text-xs"
              publishStatus={selectedJob?.publishStatus ?? node.jobPublishStatus}
              latestVersion={selectedJob?.latestVersion ?? node.jobLatestVersion}
            />
            <p className="text-xs leading-5 text-muted-foreground">目标服务器、工作目录和脚本在节点执行时读取 Shell 作业的最新已发布版本；发布 Shell 作业后无需重新发布工作流。</p>
          </>
        ) : (
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">{node.nodeType === 'DB_SQL' ? '绑定 DB SQL 作业' : '绑定 Flink SQL 或 Flink JAR 作业'}</span>
            <Select
              value={String(node.jobId)}
              onValueChange={(value) => {
                const nextJob = atomicJobs.find((job) => String(job.id) === value);
                if (!nextJob) return;
                onNodeChange({
                  ...node,
                  jobId: nextJob.id,
                  jobRuntimeName: node.nodeType === 'FLINK' ? nextJob.runtimeName : undefined,
                  databaseConnectionName: node.nodeType === 'DB_SQL' ? nextJob.databaseConnectionName : undefined,
                  jobRuntimeMode: nextJob.runtimeMode,
                  jobPublishStatus: nextJob.publishStatus,
                  jobLatestVersion: nextJob.latestVersion,
                  jobLatestVersionImagePublishStatus: nextJob.latestVersionImagePublishStatus,
                  jobName: nextJob.name,
                  jobDescription: nextJob.desc,
                  type: nextJob.type,
                });
              }}
              options={jobOptions}
              placeholder={jobsLoading ? '正在搜索作业...' : node.nodeType === 'DB_SQL' ? '请选择 DB SQL 作业' : '请选择 Flink SQL 或 Flink JAR 作业'}
              searchValue={jobKeyword}
              onSearchChange={onJobSearchChange}
              searchPlaceholder={node.nodeType === 'DB_SQL' ? '搜索 DB SQL 作业名称、描述或 ID' : '搜索 Flink SQL 或 Flink JAR 作业名称、描述或 ID'}
              loading={jobsLoading}
              loadingText="正在搜索原子作业..."
              emptyText={jobKeyword.trim() ? '未找到匹配的作业' : node.nodeType === 'DB_SQL' ? '暂无 DB SQL 作业，请先到运维开发创建' : '暂无 Flink SQL 或 Flink JAR 作业'}
            />
            {(selectedJob?.desc || node.jobDescription) ? (
              <Tooltip asChild content={selectedJob?.desc ?? node.jobDescription ?? ''}><div className="mt-1.5 line-clamp-2 break-words text-xs font-medium leading-5 text-muted-foreground">
                {selectedJob?.desc ?? node.jobDescription}
              </div></Tooltip>
            ) : null}
            <div className="mt-2">
              <SchedulerRunVersionBadge
                className="text-xs"
                publishStatus={selectedJob?.publishStatus ?? node.jobPublishStatus}
                latestVersion={selectedJob?.latestVersion ?? node.jobLatestVersion}
                latestVersionImagePublishStatus={selectedJob?.latestVersionImagePublishStatus ?? node.jobLatestVersionImagePublishStatus}
              />
            </div>
            {isStreamingFlinkNode ? (
              <p className="mt-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] leading-5 text-blue-900">
                流作业提交成功后，此节点即完成并放行下游；流作业会继续运行，可在作业列表查看状态。节点重试仅用于提交失败，不监控后续运行故障。
              </p>
            ) : null}
            {node.nodeType === 'DB_SQL' && <p className="mt-2 text-xs leading-5 text-muted-foreground">
              工作流只绑定作业；连接、SQL 类型和可选结果断言均从该作业的最新已发布版本读取。SQL 执行错误或结果断言不满足时，节点失败并按工作流告警配置通知。
            </p>}
          </div>
        )}
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">节点执行状态</span>
            <Select
              value={node.executionEnabled ? 'enabled' : 'disabled'}
              onValueChange={(value) => onNodeChange({ ...node, executionEnabled: value === 'enabled' })}
              options={[
                { label: '正常执行', value: 'enabled' },
                { label: '禁止执行（运行时跳过）', value: 'disabled' },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field
              label="满足依赖后延迟启动（秒）"
              type="number"
              min={0}
              max={86400}
              value={node.startDelaySeconds}
              onChange={(event) => onNodeChange({ ...node, startDelaySeconds: Number(event.target.value) })}
              hint="根节点从工作流触发时开始计时；最多 24 小时。"
            />
            <Field
              label="完成后延迟下游（秒）"
              type="number"
              min={0}
              max={86400}
              value={node.downstreamDelaySeconds}
              onChange={(event) => onNodeChange({ ...node, downstreamDelaySeconds: Number(event.target.value) })}
              hint={`${isStreamingFlinkNode ? '流作业提交成功' : '节点结束'}后再放行下游；无下游节点时不生效。最多 24 小时。`}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">最大容错重试次数</span>
              <Select
                value={String(node.maxRetries)}
                onValueChange={(value) => onNodeChange({ ...node, maxRetries: Number(value) })}
                options={[
                  { label: '0 次 (失败不重试)', value: '0' },
                  { label: '1 次', value: '1' },
                  { label: '3 次 (推荐策略)', value: '3' },
                  { label: '5 次', value: '5' },
                ]}
              />
            </div>
            <Field label="重试间隔时长 (秒)" type="number" value={node.retryInterval} onChange={(event) => onNodeChange({ ...node, retryInterval: Number(event.target.value) })} min={10} />
          </div>

          {!isStreamingFlinkNode ? (
            <div className="grid grid-cols-2 gap-4">
              <Field label="超时判定时间 (分钟)" type="number" value={node.timeoutMinutes} onChange={(event) => onNodeChange({ ...node, timeoutMinutes: Number(event.target.value) })} placeholder="0 代表不限" min={0} />
              {node.nodeType === 'DB_SQL' ? (
                <p className="self-center rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-900">
                  到达超时时间后，JDBC 驱动会尝试取消当前 SQL；此策略不适用于 Flink 作业。
                </p>
              ) : <div>
                <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">超时处理策略</span>
                <Select
                  value={node.onTimeout}
                  onValueChange={(value) => onNodeChange({ ...node, onTimeout: value as WorkflowNode['onTimeout'] })}
                  options={node.nodeType === 'SHELL' ? [
                    { label: '超时后断开 Shell 会话', value: 'KILL_AND_ALARM' },
                  ] : [
                    { label: '仅标记节点超时', value: 'ALARM_ONLY' },
                    { label: '超时后取消 Flink 作业', value: 'KILL_AND_ALARM' },
                  ]}
                />
              </div>}
            </div>
          ) : null}
          {node.nodeType === 'DB_SQL' ? (
            <p className="-mt-2 text-[11px] leading-5 text-muted-foreground">数据变更 SQL 不会自动重试，避免超时或连接中断后重复写入；查询 SQL 按节点配置重试，断言不满足会使节点失败。</p>
          ) : null}
      </div>
    </Modal>
  );
}

export function CreateWorkflowModal({
  description,
  tags,
  copySourceName,
  submitting = false,
  name,
  onClose,
  onConfirm,
  onDescriptionChange,
  onTagsChange,
  onNameChange,
  open,
}: {
  description: string;
  tags: string;
  copySourceName?: string;
  submitting?: boolean;
  name: string;
  onClose: (open: boolean) => void;
  onConfirm: () => void;
  onDescriptionChange: (value: string) => void;
  onTagsChange: (value: string) => void;
  onNameChange: (value: string) => void;
  open: boolean;
}) {
  const canConfirm = Boolean(name.trim()) && name.trim().length <= 256;

  return (
    <Modal open={open} onOpenChange={onClose} title={copySourceName ? '复制工作流' : '新建调度工作流'} submitLabel={copySourceName ? '复制' : '创建'} onSubmit={onConfirm} submitDisabled={!canConfirm || submitting} submitLoading={submitting} closeDisabled={submitting}>
      <fieldset disabled={submitting} className="space-y-4">
        {copySourceName ? <p className="break-all text-sm text-muted-foreground">来源：{copySourceName}</p> : null}
        <Field maxLength={256} label="工作流名称" placeholder="例如：user_log_analysis_workflow" value={name} onChange={(event) => onNameChange(event.target.value)} required error={!name.trim() ? '请输入工作流名称' : undefined} />
        {!copySourceName ? <Field maxLength={512} label="标签" placeholder="多个标签用逗号分隔，例如：每日,核心链路" value={tags} onChange={(event) => onTagsChange(event.target.value)} /> : null}
        <p className="text-xs text-muted-foreground">{copySourceName ? '复制已保存的节点、连线、变量及调度和告警配置，仍引用原作业。副本保持暂停且未发布，不复制发布版本和运行记录。' : '创建后从左侧拖入 Flink SQL、Flink JAR、DB SQL 或 Shell 作业；发布或运行工作流前需先发布对应作业。'}</p>
        <Textarea label="描述说明" placeholder="请输入此数据调度工作流的具体业务背景和上下游职责..." value={description} onChange={(event) => onDescriptionChange(event.target.value)} />
      </fieldset>
    </Modal>
  );
}
