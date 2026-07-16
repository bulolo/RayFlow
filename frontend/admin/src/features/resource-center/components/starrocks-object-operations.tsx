'use client';

import { useMemo, useState } from 'react';
import { Button, Field } from '@/components/ui';
import { OperationCard, OperationSection } from '@/features/resource-center/components/starrocks-operation-ui';
import {
  objectTypeLabel,
  parseStarRocksPartitions,
  quoteSqlIdentifier,
  type StarRocksPartitionOption,
} from '@/features/resource-center/lib/starrocks-browser-utils';

export function StarRocksObjectOperationsPanel({ catalogName, databaseName, disabled, objectName, objectType, partitionsLoading, partitionRows, onExecute }: {
  catalogName: string;
  databaseName: string;
  disabled: boolean;
  objectName: string;
  objectType?: string | null;
  partitionsLoading: boolean;
  partitionRows: Array<Record<string, unknown>>;
  onExecute: (sql: string, successMessage: string) => void;
}) {
  const [pendingDanger, setPendingDanger] = useState<{ label: string; sql: string; successMessage: string } | null>(null);
  const [partitionStart, setPartitionStart] = useState('');
  const [partitionEnd, setPartitionEnd] = useState('');
  const qualifiedName = `${quoteSqlIdentifier(catalogName)}.${quoteSqlIdentifier(databaseName)}.${quoteSqlIdentifier(objectName)}`;
  const isMaterializedView = objectType === 'MATERIALIZED_VIEW';
  const isView = objectType === 'VIEW';
  const readableObjectType = objectTypeLabel(objectType);
  const partitionOptions = useMemo(() => parseStarRocksPartitions(partitionRows).slice(0, 20), [partitionRows]);
  const selectedPartition = partitionOptions.find((partition) => partition.start === partitionStart && partition.end === partitionEnd);
  const dropSql = isMaterializedView
    ? `DROP MATERIALIZED VIEW ${qualifiedName};`
    : isView ? `DROP VIEW ${qualifiedName};` : `DROP TABLE ${qualifiedName};`;

  function executeSafe(sql: string, successMessage: string) {
    setPendingDanger(null);
    onExecute(sql, successMessage);
  }

  function selectPartitionRange(partition: StarRocksPartitionOption) {
    if (!partition.start || !partition.end) return;
    setPartitionStart(partition.start);
    setPartitionEnd(partition.end);
  }

  return <div className="space-y-5">
    <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div><div className="text-xs font-bold uppercase tracking-[0.22em] text-slate-400">操作对象</div>
          <div className="mt-1 flex flex-wrap items-center gap-2"><span className="text-base font-black text-slate-950">{objectName}</span>
            <span className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600">{readableObjectType}</span></div>
          <div className="mt-1 text-xs font-semibold text-slate-500">操作会直接作用到当前 StarRocks 对象，请先确认 Catalog、库名和对象名。</div></div>
        <div className="max-w-full overflow-auto rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 font-mono text-xs font-semibold text-slate-100 shadow-inner">{qualifiedName}</div>
      </div>
    </div>

    <OperationSection eyebrow="物化视图"
      description={isMaterializedView ? '物化视图刷新相关维护操作集中在这里。' : '当前对象不是物化视图，刷新维护不可用。'}
      tone={isMaterializedView ? 'primary' : 'muted'} title="刷新维护">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
        <div className="grid gap-3 md:grid-cols-3">
          <OperationCard title="全量刷新" description={isMaterializedView ? '重算物化视图全量数据。' : '仅物化视图支持。'} actionLabel="全量刷新" featured
            disabled={disabled || !isMaterializedView} onAction={() => executeSafe(`REFRESH MATERIALIZED VIEW ${qualifiedName} COMPLETE;`, '物化视图全量刷新已提交')} />
          <OperationCard title="强制刷新" description={isMaterializedView ? '忽略常规判断，强制触发刷新。' : '仅物化视图支持。'} actionLabel="强制刷新"
            disabled={disabled || !isMaterializedView} onAction={() => executeSafe(`REFRESH MATERIALIZED VIEW ${qualifiedName} FORCE;`, '物化视图强制刷新已提交')} />
          <OperationCard title="取消刷新" description={isMaterializedView ? '取消当前物化视图刷新任务。' : '仅物化视图支持。'} actionLabel="取消刷新"
            disabled={disabled || !isMaterializedView} onAction={() => executeSafe(`CANCEL REFRESH MATERIALIZED VIEW ${qualifiedName};`, '物化视图刷新已取消')} />
        </div>
        <div className="rounded-xl border border-sky-100 bg-sky-50/70 p-4 shadow-sm">
          <div className="flex items-start justify-between gap-3"><div><div className="text-sm font-black text-slate-950">按分区刷新</div>
            <div className="mt-1 text-xs font-semibold leading-5 text-slate-500">优先从分区列表选择范围，必要时再手动修正 START/END。</div></div>
            <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-sky-700">{selectedPartition ? selectedPartition.name : '未选择'}</span></div>
          <div className="mt-3 rounded-lg border border-white/70 bg-white/70 p-2">
            <div className="mb-2 flex items-center justify-between gap-2 px-1"><span className="text-[11px] font-black uppercase tracking-widest text-slate-400">可选分区</span>
              <span className="text-[11px] font-bold text-slate-400">{partitionsLoading ? '加载中' : partitionOptions.length ? `显示 ${partitionOptions.length} 个` : '暂无分区'}</span></div>
            {partitionOptions.length ? <div className="max-h-44 space-y-1 overflow-auto pr-1">{partitionOptions.map((partition) => {
              const selectable = Boolean(partition.start && partition.end);
              const active = selectable && partition.start === partitionStart && partition.end === partitionEnd;
              return <button key={`${partition.name}-${partition.start}-${partition.end}`} type="button"
                disabled={disabled || !isMaterializedView || !selectable} onClick={() => selectPartitionRange(partition)}
                className={`flex w-full items-start justify-between gap-3 rounded-md px-2.5 py-2 text-left transition ${active ? 'bg-sky-100 text-sky-900' : selectable ? 'hover:bg-slate-50' : 'cursor-not-allowed opacity-60'}`}>
                <span className="min-w-0"><span className="block truncate text-xs font-black text-slate-800">{partition.name}</span>
                  <span className="mt-0.5 block truncate font-mono text-[11px] font-semibold text-slate-500">{selectable ? `${partition.start} → ${partition.end}` : partition.range || '未识别到范围'}</span></span>
                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">{selectable ? partition.source === 'name' ? '推导' : '选择' : '手填'}</span>
              </button>;
            })}</div> : <div className="rounded-md border border-dashed border-slate-200 px-3 py-6 text-center text-xs font-semibold text-slate-400">
              {partitionsLoading ? '正在加载分区信息...' : '当前对象暂无分区信息，或返回结果未包含可识别范围。'}</div>}
          </div>
          <div className="mt-3 rounded-xl border border-white/70 bg-white/80 p-3">
            <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between"><div><div className="text-xs font-black text-slate-800">刷新范围</div>
              <div className="mt-0.5 text-[11px] font-semibold text-slate-500">生成 <span className="font-mono">PARTITION START(...) END(...)</span>，可手动修正。</div></div>
              {partitionStart || partitionEnd ? <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => { setPartitionStart(''); setPartitionEnd(''); }}>清空范围</Button> : null}</div>
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
              <Field label="START" value={partitionStart} onChange={(event) => setPartitionStart(event.target.value)} placeholder="2026-01-01" />
              <Field label="END" value={partitionEnd} onChange={(event) => setPartitionEnd(event.target.value)} placeholder="2026-01-02" />
              <Button size="sm" variant="primary" className="h-10 whitespace-nowrap"
                disabled={disabled || !isMaterializedView || !partitionStart.trim() || !partitionEnd.trim()}
                onClick={() => executeSafe(`REFRESH MATERIALIZED VIEW ${qualifiedName} PARTITION START("${partitionStart.trim()}") END("${partitionEnd.trim()}");`, '物化视图分区刷新已提交')}>执行刷新</Button>
            </div>
          </div>
        </div>
      </div>
    </OperationSection>

    <OperationSection eyebrow="维护操作" description="数据维护和删除操作分开展示，避免把清空数据和删除对象混在同一层级。" tone="danger" title="维护与危险操作">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <OperationCard title="清空表" description={isView || isMaterializedView ? '仅普通表开放清空；视图无数据可清空，物化视图请使用刷新或删除重建。' : '清空当前表全部数据。'}
          actionLabel="准备清空" tone="danger" disabled={disabled || isView || isMaterializedView}
          onAction={() => setPendingDanger({ label: '确认清空表', sql: `TRUNCATE TABLE ${qualifiedName};`, successMessage: '表数据已清空' })} />
        <OperationCard title={`删除${readableObjectType}`} description="删除当前对象定义及相关数据。该操作不可撤销。" actionLabel="准备删除" tone="danger" disabled={disabled}
          onAction={() => setPendingDanger({ label: '确认删除对象', sql: dropSql, successMessage: '对象已删除' })} />
      </div>
      {pendingDanger ? <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4">
        <div className="text-sm font-black text-rose-800">{pendingDanger.label}</div><div className="mt-1 text-xs font-semibold leading-5 text-rose-700">请确认要执行以下 SQL。该操作不可撤销。</div>
        <pre className="mt-3 overflow-auto rounded-md bg-white p-3 text-xs font-semibold text-rose-900">{pendingDanger.sql}</pre>
        <div className="mt-3 flex justify-end gap-2"><Button size="sm" onClick={() => setPendingDanger(null)} disabled={disabled}>取消</Button>
          <Button size="sm" variant="primary" className="bg-rose-600 hover:bg-rose-700" disabled={disabled} onClick={() => executeSafe(pendingDanger.sql, pendingDanger.successMessage)}>确认执行</Button></div>
      </div> : null}
    </OperationSection>
  </div>;
}
