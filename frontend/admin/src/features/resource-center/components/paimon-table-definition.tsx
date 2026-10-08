'use client';

import { Button } from '@/components/ui';
import { ObjectTable } from '@/features/resource-center/components/resource-data-table';
import { ResourceDefinitionCard } from '@/features/resource-center/components/resource-definition-card';
import type { PaimonTableDefinitionResponse } from '@/shared/api';
import { toast } from '@/lib/toast';

export function TableDefinitionPanel({ definition }: { definition?: PaimonTableDefinitionResponse }) {
  if (!definition) {
    return (
      <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
        暂无表定义信息
      </div>
    );
  }
  const tableDefinition = definition;
  const options = Object.entries(definition.options ?? {}).map(([key, value]) => ({ key, value }));

  async function copySql() {
    try {
      await navigator.clipboard.writeText(tableDefinition.createTableSql ?? '');
      toast.success('表定义 SQL 已复制');
    } catch {
      toast.error('复制失败，请手动复制');
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <ResourceDefinitionCard
          label="表名"
          value={definition.qualifiedName || `${definition.databaseName}.${definition.tableName}`}
        />
        <ResourceDefinitionCard
          label="Schema"
          value={`ID ${definition.schemaId ?? '-'} / V${definition.schemaVersion ?? '-'}`}
        />
        <ResourceDefinitionCard label="主键" value={(definition.primaryKeys ?? []).join(', ') || '-'} />
        <ResourceDefinitionCard label="分区" value={(definition.partitionKeys ?? []).join(', ') || '-'} />
        <ResourceDefinitionCard
          label="Bucket"
          value={definition.numBuckets == null ? '-' : String(definition.numBuckets)}
        />
        <ResourceDefinitionCard label="Bucket Key" value={(definition.bucketKeys ?? []).join(', ') || '-'} />
        <ResourceDefinitionCard label="注释" value={definition.comment || '-'} className="md:col-span-2" />
      </div>

      <div className="rounded-lg border border-border-subtle bg-slate-950 shadow-sm">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
          <div className="text-xs font-bold uppercase tracking-widest text-slate-400">CREATE TABLE</div>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-slate-200 hover:bg-white/10 hover:text-white"
            onClick={copySql}
          >
            复制 SQL
          </Button>
        </div>
        <pre className="max-h-[360px] overflow-auto p-4 text-xs leading-5 text-slate-100">
          <code>{definition.createTableSql || '-- 暂无 DDL'}</code>
        </pre>
      </div>

      <div>
        <div className="mb-2 text-xs font-bold uppercase tracking-widest text-muted-foreground">Options</div>
        {options.length ? (
          <ObjectTable columns={['key', 'value']} rows={options} />
        ) : (
          <div className="rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm font-medium text-slate-400">
            暂无 Options
          </div>
        )}
      </div>
    </div>
  );
}
