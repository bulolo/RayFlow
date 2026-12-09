'use client';

import { Button, Field, SelectField } from '@/components/ui';
import { DatabaseSqlConnectionField } from '../database-sql-connection-field';
import type { JobRequest } from '@/shared/api';
import { useWorkspaceDataSources } from '@/shared/api/use-workspace-connections';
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
    return Array.isArray(parsed) ? parsed as ResultAssertion[] : [];
  } catch {
    return [];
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
          <div className="text-xs font-bold text-foreground">结果断言（可选）</div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            {assertions.length ? '断言满足时作业成功，不满足时作业失败并触发告警。' : '未配置时，SQL 执行成功即作业成功；添加断言后才会按查询结果判定成功或失败。'}
          </div>
        </div>
        {assertions.length > 1 ? <SelectField
          label="组合"
          value={logic}
          onValueChange={onLogicChange}
          options={[
            { label: '全部满足', value: 'AND' },
            { label: '任一满足', value: 'OR' },
          ]}
        /> : null}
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

export function DatabaseSqlSettingsPanel({ draft, groupOptions, onChange }: SettingsPanelProps) {
  const dataSources = useWorkspaceDataSources();
  const selectedSource = dataSources.data?.find((source) => draft.dataSourceConnectionId != null
    ? source.id === draft.dataSourceConnectionId && source.engine !== 'STARROCKS'
    : source.id === draft.starrocksConnectionId && source.engine === 'STARROCKS');
  const allowedOperations = selectedSource?.databaseSqlAllowedOperations ?? [];
  const assertions = parseAssertions(draft.starrocksResultAssertions);
  const setAssertions = (next: ResultAssertion[]) => updateJob(draft, onChange, {
    starrocksResultAssertions: next.length ? JSON.stringify(next) : undefined,
  });

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="mb-3 border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">
        DB SQL 作业配置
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
          <DatabaseSqlConnectionField job={draft} onChange={onChange} />
          {!draft.dataSourceConnectionId && !draft.starrocksConnectionId ? <p className="text-xs text-muted-foreground">先选择数据库连接，再设置 SQL 类型。</p> : null}
          {allowedOperations.length > 0 ? <SelectField
            label="SQL 类型"
            value={draft.starrocksStatementType ?? 'QUERY'}
            onValueChange={(value) => updateJob(draft, onChange, { starrocksStatementType: value })}
            options={[
              ...(allowedOperations.includes('QUERY') ? [{ label: '查询 · SELECT / WITH', value: 'QUERY' }] : []),
              ...(allowedOperations.includes('COMMAND') ? [{ label: '数据变更 · INSERT / UPDATE / DELETE / MERGE', value: 'COMMAND' }] : []),
              ...(allowedOperations.includes('PROCEDURE') ? [{ label: '调用存储过程 · EXEC', value: 'PROCEDURE' }] : []),
            ]}
          /> : null}
          {dataSources.isPending ? <p className="text-xs text-muted-foreground">正在读取所选数据源的 SQL 操作权限…</p> : null}
          {!dataSources.isPending && !selectedSource && (draft.dataSourceConnectionId != null || draft.starrocksConnectionId != null) ? <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">找不到当前绑定的数据源或没有查看权限，无法读取其 SQL 操作权限。</p> : null}
          {!dataSources.isPending && selectedSource && !allowedOperations.length ? <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">当前连接未允许任何 DB SQL 类型，请在数据源配置中启用需要的操作。</p> : null}
          {allowedOperations.length > 0 && !allowedOperations.includes(draft.starrocksStatementType ?? 'QUERY') ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-medium leading-5 text-rose-800">
            当前作业 SQL 类型未被绑定数据源允许。请调整数据源的 DB SQL 操作权限，或改为已允许的 SQL 类型。
          </p> : null}
          {(draft.starrocksStatementType ?? 'QUERY') === 'QUERY' ? (
            <AssertionEditor
              assertions={assertions}
              logic={draft.starrocksAssertionLogic ?? 'AND'}
              onChange={setAssertions}
              onLogicChange={(logic) => updateJob(draft, onChange, { starrocksAssertionLogic: logic })}
            />
          ) : null}
          {(draft.starrocksStatementType ?? 'QUERY') === 'PROCEDURE' ? <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium leading-5 text-amber-900">
            仅适用于已在数据源配置中允许 PROCEDURE 的 SQL Server 连接。只允许执行一条不带参数的调用，例如 EXEC [dbo].[usp_SyncSkuStockMonthly];。执行会产生数据库写入，请确认目标数据源和过程权限。
          </p> : null}
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium leading-5 text-emerald-800">
            任务调度使用作业的最新发布版本。修改连接、SQL 或断言后，请重新发布。
          </p>
        </section>
      </div>
    </div>
  );
}
