import type { ReactNode } from 'react';
import { Button, SqlCodeEditor, Tooltip } from '@/components/ui';
import { ObjectTable } from '@/features/resource-center/components/resource-data-table';
import { StarRocksPaimonDefinitionNotice } from '@/features/resource-center/components/starrocks-object-detail-panels';
import { isStarRocksPaimonCatalog } from '@/features/resource-center/lib/starrocks-browser-utils';

export function OperationSection({ children, description, eyebrow, title, tone = 'default' }: {
  children: ReactNode;
  description: string;
  eyebrow?: string;
  title: string;
  tone?: 'default' | 'primary' | 'muted' | 'danger';
}) {
  const toneClassName = tone === 'primary'
    ? 'border-sky-100 bg-white shadow-sm'
    : tone === 'muted'
      ? 'border-slate-200 bg-slate-50/70'
      : tone === 'danger'
        ? 'border-rose-100 bg-white shadow-sm'
        : 'border-border-subtle bg-white shadow-sm';

  return (
    <section className={`rounded-xl border p-3 ${toneClassName}`}>
      <div className="mb-3 flex flex-col gap-1 border-b border-border-subtle pb-2.5">
        {eyebrow ? <div className="text-[11px] font-black uppercase tracking-[0.22em] text-slate-400">{eyebrow}</div> : null}
        <div className="text-sm font-black text-slate-950">{title}</div>
        <div className="mt-1 text-xs font-semibold text-slate-500">{description}</div>
      </div>
      {children}
    </section>
  );
}

export function OperationCard({ actionLabel, actionTooltip, description, disabled, featured = false, onAction, title, tone = 'default' }: {
  actionLabel: string;
  actionTooltip?: ReactNode;
  description: string;
  disabled?: boolean;
  featured?: boolean;
  onAction: () => void;
  title: string;
  tone?: 'default' | 'danger';
}) {
  const cardClassName = tone === 'danger'
    ? 'border-rose-100 bg-rose-50/50'
    : featured
      ? 'border-sky-200 bg-gradient-to-br from-sky-50 to-white'
      : 'border-border-subtle bg-white';

  return (
    <div className={`flex min-h-28 flex-col rounded-lg border p-3 shadow-sm ${cardClassName}`}>
      <div className="text-sm font-black text-slate-950">{title}</div>
      <div className="mt-1 min-h-8 text-xs font-semibold leading-5 text-slate-500">{description}</div>
      <div className="mt-auto">
        {actionTooltip ? <Tooltip asChild content={<code>{actionTooltip}</code>} tooltipClassName="max-w-[min(90vw,48rem)] whitespace-pre-wrap break-all">
          <span className="block">
            <Button size="sm" variant={tone === 'danger' ? 'ghost' : 'primary'}
              className={tone === 'danger' ? 'w-full text-rose-600 hover:bg-rose-50 hover:text-rose-700' : 'w-full'}
              disabled={disabled} onClick={onAction}>
              {actionLabel}
            </Button>
          </span>
        </Tooltip> : <Button size="sm" variant={tone === 'danger' ? 'ghost' : 'primary'}
          className={tone === 'danger' ? 'w-full text-rose-600 hover:bg-rose-50 hover:text-rose-700' : 'w-full'}
          disabled={disabled} onClick={onAction}>
          {actionLabel}
        </Button>}
      </div>
    </div>
  );
}

export function StarRocksSqlCommandPanel({ catalogType, columns, disabled, onChangeSql, onSubmit, quickCommands, queried, rows, sql }: {
  catalogType?: string | null;
  columns: string[];
  disabled: boolean;
  onChangeSql: (sql: string) => void;
  onSubmit: () => void;
  quickCommands: Array<{ label: string; sql: string }>;
  queried: boolean;
  rows: Array<Record<string, unknown>>;
  sql: string;
}) {
  const showPaimonDefinitionNotice = isStarRocksPaimonCatalog(catalogType)
    && /^\s*SHOW\s+CREATE\s+TABLE\b/i.test(sql);

  return (
    <div className={`grid min-h-[620px] w-full gap-3 ${showPaimonDefinitionNotice ? 'grid-rows-[auto_auto_auto_minmax(0,1fr)]' : 'grid-rows-[auto_auto_minmax(0,1fr)]'}`}>
      <div className="rounded-lg border border-sky-100 bg-sky-50 px-4 py-3 text-xs font-semibold leading-5 text-sky-800">
        可执行当前 StarRocks 连接的单条 SQL。SELECT/WITH/SHOW/DESC/EXPLAIN 属于只读查询；DDL、数据变更和刷新命令需要相应的变更权限。SELECT/WITH 未写 LIMIT 时默认追加 LIMIT 1000。
      </div>
      {showPaimonDefinitionNotice ? <StarRocksPaimonDefinitionNotice /> : null}
      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-h-[260px] overflow-hidden rounded-lg border border-border-subtle xl:col-span-1">
          <SqlCodeEditor
            content={sql}
            onChange={onChangeSql}
            onSubmit={onSubmit}
            placeholder={`SELECT * FROM scm.example_table;

CREATE TABLE scm.example_table (
  id BIGINT,
  name VARCHAR(128)
)
DUPLICATE KEY(id)
DISTRIBUTED BY HASH(id) BUCKETS 8
PROPERTIES ("replication_num" = "1");`}
            submitDisabled={disabled || !sql.trim()}
          />
        </div>
        <div className="flex flex-col justify-between gap-3">
          <div className="w-44 space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">快捷命令</div>
            {quickCommands.map((command) => (
              <button key={command.label} type="button"
                className="block w-full rounded-md border border-border-subtle bg-white px-2.5 py-2 text-left text-xs font-bold text-slate-600 transition hover:border-primary/30 hover:bg-primary/5 hover:text-primary"
                onClick={() => onChangeSql(command.sql)}>{command.label}</button>
            ))}
          </div>
          <Button variant="primary" disabled={disabled || !sql.trim()} onClick={() => onSubmit()}>
            {disabled ? '执行中...' : '执行 SQL'}
          </Button>
        </div>
      </div>
      {rows.length ? <ObjectTable columns={columns} rows={rows} /> : (
        <div className="flex min-h-[260px] items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
          {queried ? '执行完成，暂无结果集' : '输入 SQL 后点击「执行 SQL」，查询默认最多返回 1000 行'}
        </div>
      )}
    </div>
  );
}
