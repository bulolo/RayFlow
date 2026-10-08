'use client';

import { Button, Field, SelectField } from '@/components/ui';
import { useDevelopmentStarRocksConnections } from '@/features/development/hooks/use-development-options';
import type { JobRequest } from '@/shared/api';
import { JobBasicSettingsFields, SettingsSectionTitle, type SettingsPanelProps } from './settings-panel-shared';

type ResultAssertion = {
  target: 'ROW_COUNT' | 'COLUMN';
  column?: string;
  operator: 'EQ' | 'NE' | 'GT' | 'GTE' | 'LT' | 'LTE' | 'IS_NULL' | 'IS_NOT_NULL';
  expectedValue?: string;
};

const defaultAssertion: ResultAssertion = {
  target: 'ROW_COUNT',
  operator: 'EQ',
  expectedValue: '0',
};

function parseAssertions(value: string | undefined): ResultAssertion[] {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]');
    return Array.isArray(parsed) && parsed.length ? parsed as ResultAssertion[] : [defaultAssertion];
  } catch {
    return [defaultAssertion];
  }
}

function updateJob(draft: JobRequest, onChange: (value: JobRequest) => void, patch: Partial<JobRequest>) {
  onChange({ ...draft, ...patch });
}

function AssertionEditor({
  assertions,
  logic,
  onChange,
  onLogicChange,
}: {
  assertions: ResultAssertion[];
  logic: string;
  onChange: (assertions: ResultAssertion[]) => void;
  onLogicChange: (logic: string) => void;
}) {
  return (
    <div className="space-y-2 rounded-lg border border-border-subtle bg-slate-50/60 p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="text-xs font-bold text-foreground">结果断言</div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            条件满足时作业成功；异常明细通常设为“返回行数 = 0”。
          </div>
        </div>
        <SelectField
          label="组合"
          value={logic}
          onValueChange={onLogicChange}
          options={[
            { label: '全部满足', value: 'AND' },
            { label: '任一满足', value: 'OR' },
          ]}
        />
      </div>
      {assertions.map((assertion, index) => {
        const patchAssertion = (patch: Partial<ResultAssertion>) => onChange(
          assertions.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
        );
        return (
          <div key={index} className="grid gap-2 rounded-md border border-border-subtle bg-white p-2 md:grid-cols-2">
            <SelectField
              label="检查对象"
              value={assertion.target}
              onValueChange={(value) => patchAssertion({ target: value as ResultAssertion['target'] })}
              options={[
                { label: '返回行数', value: 'ROW_COUNT' },
                { label: '结果列', value: 'COLUMN' },
              ]}
            />
            {assertion.target === 'COLUMN' ? (
              <Field
                label="结果列名"
                value={assertion.column ?? ''}
                onChange={(event) => patchAssertion({ column: event.target.value })}
                placeholder="例如 abnormal_count"
              />
            ) : null}
            <SelectField
              label="比较方式"
              value={assertion.operator}
              onValueChange={(value) => patchAssertion({ operator: value as ResultAssertion['operator'] })}
              options={[
                { label: '等于', value: 'EQ' },
                { label: '不等于', value: 'NE' },
                { label: '大于', value: 'GT' },
                { label: '大于等于', value: 'GTE' },
                { label: '小于', value: 'LT' },
                { label: '小于等于', value: 'LTE' },
                { label: '为空', value: 'IS_NULL' },
                { label: '非空', value: 'IS_NOT_NULL' },
              ]}
            />
            {!['IS_NULL', 'IS_NOT_NULL'].includes(assertion.operator) ? (
              <Field
                label="期望值"
                value={assertion.expectedValue ?? ''}
                onChange={(event) => patchAssertion({ expectedValue: event.target.value })}
                placeholder="输入比较值"
              />
            ) : null}
            <div className="flex items-end justify-end md:col-span-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={assertions.length === 1}
                onClick={() => onChange(assertions.filter((_, itemIndex) => itemIndex !== index))}
              >
                删除条件
              </Button>
            </div>
          </div>
        );
      })}
      <Button
        type="button"
        size="sm"
        variant="secondary"
        onClick={() => onChange([...assertions, defaultAssertion])}
      >
        添加断言
      </Button>
    </div>
  );
}

export function StarRocksSqlSettingsPanel({ draft, groupOptions, onChange }: SettingsPanelProps) {
  const assertions = parseAssertions(draft.starrocksResultAssertions);
  const connections = useDevelopmentStarRocksConnections(true);
  const setAssertions = (next: ResultAssertion[]) => updateJob(draft, onChange, {
    starrocksResultAssertions: JSON.stringify(next),
  });

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="mb-3 border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">
        StarRocks SQL 作业配置
      </div>
      <div className="space-y-4">
        <section className="space-y-3">
          <SettingsSectionTitle>基本信息</SettingsSectionTitle>
          <JobBasicSettingsFields
            draft={draft}
            groupOptions={groupOptions}
            onChange={onChange}
            tagPlaceholder="例如：dim,inspection"
          />
        </section>
        <section className="space-y-3 border-t border-border-subtle pt-4">
          <SettingsSectionTitle>运行配置</SettingsSectionTitle>
          <SelectField
            label="StarRocks 连接"
            value={String(draft.starrocksConnectionId ?? '')}
            onValueChange={(value) => updateJob(draft, onChange, { starrocksConnectionId: Number(value) || undefined })}
            options={[
              { label: '选择 StarRocks 连接', value: '' },
              ...(connections.data ?? []).map((connection) => ({
                label: `${connection.connectionName} · ${connection.feAddress}:${connection.queryPort}`,
                value: String(connection.id),
              })),
            ]}
            required
            error={!draft.starrocksConnectionId ? '请选择 StarRocks 连接' : undefined}
            hint="连接在资源中心 → StarRocks 中维护。"
          />
          <SelectField
            label="执行方式"
            value={draft.starrocksExecutionMode ?? 'QUERY'}
            onValueChange={(value) => updateJob(draft, onChange, { starrocksExecutionMode: value })}
            options={[
              { label: '查询 · SELECT', value: 'QUERY' },
              { label: '结果校验 · 按条件判定', value: 'CHECK' },
              { label: '数据变更 · INSERT / UPDATE / DELETE', value: 'COMMAND' },
            ]}
          />
          {draft.starrocksExecutionMode === 'CHECK' ? (
            <AssertionEditor
              assertions={assertions}
              logic={draft.starrocksAssertionLogic ?? 'AND'}
              onChange={setAssertions}
              onLogicChange={(logic) => updateJob(draft, onChange, { starrocksAssertionLogic: logic })}
            />
          ) : null}
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium leading-5 text-emerald-800">
            保存并发布后，任务调度节点通过作业 ID 引用该版本。修改连接、SQL 或断言后需重新发布，再在工作流中保存以切换版本。
          </p>
        </section>
      </div>
    </div>
  );
}
