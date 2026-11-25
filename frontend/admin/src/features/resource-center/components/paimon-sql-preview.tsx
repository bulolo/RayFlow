'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button, Textarea } from '@/components/ui';
import { getErrorMessage } from '@/lib/error-message';
import { queryPaimonTableSql } from '@/shared/api';
import { ObjectTable } from './resource-data-table';

function quoteFlinkIdentifier(value: string) {
  return `\`${value.replace(/\`/g, '\`\`')}\``;
}

interface PaimonSqlPreviewProps {
  catalogId: number;
  catalogName: string;
  databaseName: string;
  tableName: string;
  hidden: boolean;
}

export function PaimonSqlPreview({ catalogId, catalogName, databaseName, tableName, hidden }: PaimonSqlPreviewProps) {
  const tableReference = [catalogName, databaseName, tableName].map(quoteFlinkIdentifier).join('.');
  const defaultSql = `SELECT * FROM ${tableReference} LIMIT 100;`;
  const [sqlDraft, setSqlDraft] = useState(defaultSql);
  const sqlQuery = useMutation({
    mutationFn: (sql: string) => queryPaimonTableSql(catalogId, databaseName, tableName, { sql, limit: 100 }),
  });
  const currentPreview = sqlQuery.data?.databaseName === databaseName && sqlQuery.data.tableName === tableName
    ? sqlQuery.data
    : undefined;
  const previewColumns = currentPreview?.columns ?? [];
  const previewRows = (currentPreview?.data ?? []) as Array<Record<string, unknown>>;
  const previewQueried = Boolean(currentPreview);
  const onlyColumn = previewColumns[0]?.name;
  const onlyValue = onlyColumn ? previewRows[0]?.[onlyColumn] : undefined;
  const longSingleCell = previewRows.length === 1 && previewColumns.length === 1
    && typeof onlyValue === 'string' && onlyValue.length > 120;

  return (
    <div hidden={hidden} className="space-y-3">
      <div className="rounded-xl border border-border-subtle bg-white p-3 shadow-sm">
        <div className="mb-2.5 flex items-center justify-between gap-3">
          <div className="text-xs font-bold text-slate-700">常用语句</div>
          <div className="text-[10px] font-medium text-slate-400">自动填入当前 Catalog / Database / Table</div>
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            {
              label: '查询前 100 行',
              sql: defaultSql,
            },
            {
              label: '统计行数',
              sql: `SELECT COUNT(*) AS row_count FROM ${tableReference};`,
            },
            {
              label: '查看表结构',
              sql: `DESCRIBE ${quoteFlinkIdentifier(tableName)};`,
            },
            {
              label: '查看建表语句',
              sql: `SHOW CREATE TABLE ${quoteFlinkIdentifier(tableName)};`,
            },
          ].map((template) => (
            <Button key={template.label} size="sm" variant="secondary" className="h-8 rounded-md px-2.5 text-[11px]" onClick={() => setSqlDraft(template.sql)}>
              {template.label}
            </Button>
          ))}
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border border-border-subtle bg-white shadow-sm">
        <div className="border-b border-border-subtle bg-slate-50/70 px-3 py-2 text-xs font-bold text-slate-600">Flink SQL</div>
        <div className="p-3">
          <Textarea
            label="SQL 编辑器"
            value={sqlDraft}
            onChange={(event) => setSqlDraft(event.target.value)}
            rows={6}
            spellCheck={false}
            className="min-h-36 resize-y border-0 bg-slate-950 px-3 py-3 font-mono text-xs leading-5 text-slate-100 focus:ring-2 focus:ring-primary/30"
            placeholder="输入只读 Flink SQL 查询"
            hint="支持 SELECT、WITH、SHOW、DESCRIBE 和 EXPLAIN；每次最多读取 100 行。"
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[11px] font-medium text-slate-400">
              当前对象：{catalogName}.{databaseName}.{tableName}
            </div>
            <Button
              size="sm"
              variant="primary"
              disabled={sqlQuery.isPending || !sqlDraft.trim()}
              onClick={() => sqlQuery.mutate(sqlDraft)}
            >
              {sqlQuery.isPending ? '执行中…' : '执行 SQL'}
            </Button>
          </div>
        </div>
      </div>
      {sqlQuery.error && (
        <p role="alert" className="rounded-lg border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
          Paimon 预览失败：{getErrorMessage(sqlQuery.error, '请检查 Paimon Catalog 配置、后端 Paimon 依赖及内置运行时 SQL Gateway')}
        </p>
      )}
      <section className="overflow-hidden rounded-xl border border-border-subtle bg-white shadow-sm">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle bg-slate-50/70 px-3 py-2">
          <div className="text-xs font-bold text-slate-700">查询结果</div>
          {previewQueried ? (
            <div className="text-[11px] font-medium text-slate-400">
              {previewRows.length} 行{currentPreview?.truncated ? ' · 已达到结果上限' : ''}
            </div>
          ) : null}
        </div>
        <div className="p-3" aria-busy={sqlQuery.isPending}>
          {longSingleCell ? (
            <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-5 text-slate-100">
              {onlyValue}
            </pre>
          ) : previewRows.length ? (
            <ObjectTable columns={previewColumns.map((column) => column.name ?? '-')} rows={previewRows} />
          ) : (
            <div className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm font-medium text-slate-400">
              {previewQueried ? '查询完成，没有返回数据行' : '选择常用语句或输入 SQL 后执行查询'}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
