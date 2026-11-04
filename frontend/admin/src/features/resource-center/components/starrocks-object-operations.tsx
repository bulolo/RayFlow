'use client';

import { Tooltip } from '@/components/ui';
import { useMemo, useState } from 'react';
import { Button, Field } from '@/components/ui';
import { OperationCard, OperationSection } from '@/features/resource-center/components/starrocks-operation-ui';
import {
  buildStarRocksMaterializedViewCancelSql,
  buildStarRocksMaterializedViewDropSql,
  buildStarRocksMaterializedViewPartitionRefreshSql,
  buildStarRocksMaterializedViewRefreshSql,
  buildStarRocksMaterializedViewStatusSql,
  buildStarRocksExternalTableRefreshSql,
  objectTypeLabel,
  parseStarRocksPartitions,
  quoteSqlIdentifier,
  type StarRocksPartitionOption,
} from '@/features/resource-center/lib/starrocks-browser-utils';

export function StarRocksObjectOperationsPanel({ catalogName, catalogType, databaseName, disabled, mvActiveStatus, objectName, objectType, onQuickActionHandled, onRefreshMvActiveStatus, partitionsLoading, partitionRows, quickAction, onExecute }: {
  catalogName: string;
  catalogType?: string | null;
  databaseName: string;
  disabled: boolean;
  mvActiveStatus: boolean | null;
  objectName: string;
  objectType?: string | null;
  onRefreshMvActiveStatus: (databaseName: string, objectName: string) => Promise<boolean | null>;
  partitionsLoading: boolean;
  partitionRows: Array<Record<string, unknown>>;
  quickAction?: 'truncate' | 'drop' | null;
  onQuickActionHandled?: () => void;
  onExecute: (sql: string, successMessage: string) => Promise<boolean>;
}) {
  const [pendingDanger, setPendingDanger] = useState<{ label: string; sql: string; successMessage: string } | null>(null);
  const [partitionStart, setPartitionStart] = useState('');
  const [partitionEnd, setPartitionEnd] = useState('');
  const [loadingMvStatus, setLoadingMvStatus] = useState(false);
  const qualifiedName = `${quoteSqlIdentifier(catalogName)}.${quoteSqlIdentifier(databaseName)}.${quoteSqlIdentifier(objectName)}`;
  const isMaterializedView = objectType === 'MATERIALIZED_VIEW';
  const isView = objectType === 'VIEW';
  const isPaimonCatalog = catalogType?.trim().toLowerCase() === 'paimon';
  const isPaimonExternalTable = isPaimonCatalog && !isView && !isMaterializedView;
  const readableObjectType = objectTypeLabel(objectType);
  const partitionOptions = useMemo(() => parseStarRocksPartitions(partitionRows).slice(0, 20), [partitionRows]);
  const selectedPartition = partitionOptions.find((partition) => partition.start === partitionStart && partition.end === partitionEnd);
  const dropSql = isMaterializedView
    ? buildStarRocksMaterializedViewDropSql(catalogName, databaseName, objectName)
    : isView ? `DROP VIEW ${qualifiedName};` : `DROP TABLE ${qualifiedName};`;
  const deactivateMaterializedViewSql = buildStarRocksMaterializedViewStatusSql(databaseName, objectName, 'INACTIVE');
  const activateMaterializedViewSql = buildStarRocksMaterializedViewStatusSql(databaseName, objectName, 'ACTIVE');

  const quickPendingDanger = quickAction === 'truncate' && !isView
    ? { label: '确认清空表', sql: `TRUNCATE TABLE ${qualifiedName};`, successMessage: '表数据已清空' }
    : quickAction === 'drop'
      ? { label: '确认删除对象', sql: dropSql, successMessage: '对象已删除' }
      : null;
  const effectivePendingDanger = pendingDanger ?? quickPendingDanger;

  async function executeSafe(sql: string, successMessage: string) {
    setPendingDanger(null);
    onQuickActionHandled?.();
    const succeeded = await onExecute(sql, successMessage);
    if (succeeded && (sql === deactivateMaterializedViewSql || sql === activateMaterializedViewSql)) {
      setLoadingMvStatus(true);
      await onRefreshMvActiveStatus(databaseName, objectName);
      setLoadingMvStatus(false);
    }
  }

  function selectPartitionRange(partition: StarRocksPartitionOption) {
    if (!partition.start || !partition.end) return;
    setPartitionStart(partition.start);
    setPartitionEnd(partition.end);
  }

  return <div className="mx-auto max-w-6xl space-y-4 pb-2">
    {isMaterializedView ? <OperationSection eyebrow="STARROCKS MATERIALIZED VIEW"
      description="管理刷新任务、物化视图启用状态和分区刷新。悬停操作按钮可查看实际执行的 SQL。"
      tone="primary" title="刷新控制">
      <div className="grid gap-3">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <OperationCard title="常规刷新" description="由 StarRocks 判断并刷新需要更新的分区。" actionLabel="刷新" actionTooltip={buildStarRocksMaterializedViewRefreshSql(catalogName, databaseName, objectName)} featured
            disabled={disabled} onAction={() => executeSafe(buildStarRocksMaterializedViewRefreshSql(catalogName, databaseName, objectName), '物化视图刷新已提交')} />
          <OperationCard title="全量刷新" description="忽略变化判断，强制刷新全部分区。" actionLabel="全量刷新" actionTooltip={buildStarRocksMaterializedViewRefreshSql(catalogName, databaseName, objectName, true)}
            disabled={disabled} onAction={() => executeSafe(buildStarRocksMaterializedViewRefreshSql(catalogName, databaseName, objectName, true), '物化视图全量刷新已提交')} />
          <OperationCard title="取消刷新" description="只取消当前运行中的刷新任务，不会暂停后续自动刷新。" actionLabel="取消刷新" actionTooltip={buildStarRocksMaterializedViewCancelSql(catalogName, databaseName, objectName)}
            disabled={disabled} onAction={() => executeSafe(buildStarRocksMaterializedViewCancelSql(catalogName, databaseName, objectName), '物化视图刷新已取消')} />
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-3xl">
            <div className="text-xs font-black text-amber-950">物化视图状态</div>
            <div className="mt-1 text-xs font-semibold leading-5 text-amber-800">启用后，物化视图按定义自动刷新并参与查询改写。停用会停止自动刷新并关闭查询改写，但仍可直接查询物化视图。</div>
            <div className="mt-2 text-xs font-bold text-amber-950">当前状态：{loadingMvStatus ? '正在读取…' : mvActiveStatus === null ? '未知' : mvActiveStatus ? '启用' : '停用'}</div>
            </div>
            <div className="grid shrink-0 grid-cols-2 gap-2">
              <Tooltip asChild content={<code>{deactivateMaterializedViewSql}</code>} tooltipClassName="max-w-[min(90vw,48rem)] whitespace-pre-wrap break-all">
                <span><Button size="sm" variant="ghost" className="text-rose-700 hover:bg-rose-100" disabled={disabled || loadingMvStatus || mvActiveStatus === false || mvActiveStatus === null}
                  onClick={() => void executeSafe(deactivateMaterializedViewSql, '物化视图已停用')}>停用</Button></span>
              </Tooltip>
              <Tooltip asChild content={<code>{activateMaterializedViewSql}</code>} tooltipClassName="max-w-[min(90vw,48rem)] whitespace-pre-wrap break-all">
                <span><Button size="sm" variant="primary" disabled={disabled || loadingMvStatus || mvActiveStatus === true || mvActiveStatus === null}
                  onClick={() => executeSafe(activateMaterializedViewSql, '物化视图已启用')}>启用</Button></span>
              </Tooltip>
            </div>
          </div>
        </div>
        <div className="grid gap-3 rounded-xl border border-sky-100 bg-sky-50/60 p-3 shadow-sm xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0 rounded-lg border border-white/70 bg-white/80 p-2">
            <div className="mb-2 flex items-center justify-between gap-2 px-1">
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-xs font-black text-slate-900">按分区刷新</span>
                <span className="truncate text-[11px] font-semibold text-slate-500">选择范围后执行 START/END 刷新</span>
              </div>
              <span className="shrink-0 text-[11px] font-bold text-slate-400">{partitionsLoading ? '加载中' : partitionOptions.length ? `${partitionOptions.length} 个` : '暂无分区'}</span>
            </div>
            {partitionOptions.length ? <div className="max-h-56 space-y-1 overflow-auto pr-1">{partitionOptions.map((partition) => {
              const selectable = Boolean(partition.start && partition.end);
              const active = selectable && partition.start === partitionStart && partition.end === partitionEnd;
              return <button key={`${partition.name}-${partition.start}-${partition.end}`} type="button"
                disabled={disabled || !isMaterializedView || !selectable} onClick={() => selectPartitionRange(partition)}
                className={`flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-1.5 text-left transition ${active ? 'bg-sky-100 text-sky-900' : selectable ? 'hover:bg-slate-50' : 'cursor-not-allowed opacity-60'}`}>
                <span className="min-w-0"><span className="block truncate text-xs font-black text-slate-800">{partition.name}</span>
                  <span className="mt-0.5 block truncate font-mono text-[11px] font-semibold text-slate-500">{selectable ? `${partition.start} → ${partition.end}` : partition.range || '未识别到范围'}</span></span>
                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">{selectable ? partition.source === 'name' ? '推导' : '选择' : '手填'}</span>
              </button>;
            })}</div> : <div className="rounded-md border border-dashed border-slate-200 px-3 py-6 text-center text-xs font-semibold text-slate-400">
              {partitionsLoading ? '正在加载分区信息...' : '当前对象暂无分区信息，或返回结果未包含可识别范围。'}</div>}
          </div>
          <div className="rounded-lg border border-white/70 bg-white/90 p-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-black text-slate-800">刷新范围</div>
                <div className="mt-0.5 truncate text-[11px] font-semibold text-slate-500">{selectedPartition ? selectedPartition.name : '未选择分区'}</div>
              </div>
              {partitionStart || partitionEnd ? <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => { setPartitionStart(''); setPartitionEnd(''); }}>清空范围</Button> : null}</div>
            <div className="grid gap-3">
              <Field label="START" value={partitionStart} onChange={(event) => setPartitionStart(event.target.value)} placeholder="2026-01-01" />
              <Field label="END" value={partitionEnd} onChange={(event) => setPartitionEnd(event.target.value)} placeholder="2026-01-02" />
              <Tooltip asChild content={<code>{buildStarRocksMaterializedViewPartitionRefreshSql(catalogName, databaseName, objectName, partitionStart, partitionEnd)}</code>} tooltipClassName="max-w-[min(90vw,48rem)] whitespace-pre-wrap break-all">
                <span className="block"><Button size="sm" variant="primary" className="h-8 w-full whitespace-nowrap"
                  disabled={disabled || !isMaterializedView || !partitionStart.trim() || !partitionEnd.trim()}
                  onClick={() => executeSafe(buildStarRocksMaterializedViewPartitionRefreshSql(catalogName, databaseName, objectName, partitionStart, partitionEnd), '物化视图分区刷新已提交')}>执行刷新</Button></span>
              </Tooltip>
            </div>
          </div>
        </div>
      </div>
    </OperationSection> : null}

    {isPaimonExternalTable ? <OperationSection eyebrow="PAIMON CATALOG" description="重新读取当前 Paimon 外部表的元数据缓存。" tone="default" title="刷新外部表元数据">
      <OperationCard
        title="同步元数据缓存"
        description="表结构或 Paimon 数据变更后，可执行此操作同步 StarRocks 缓存。"
        actionLabel="刷新元数据"
        actionTooltip={buildStarRocksExternalTableRefreshSql(catalogName, databaseName, objectName)}
        featured
        disabled={disabled}
        onAction={() => executeSafe(buildStarRocksExternalTableRefreshSql(catalogName, databaseName, objectName), 'Paimon 外部表元数据刷新已提交')}
      />
    </OperationSection> : null}

    <OperationSection eyebrow="DATA MAINTENANCE" description="执行前会再次展示目标 SQL 供确认。" tone="danger" title="数据维护">
      <div className="grid gap-3 md:grid-cols-2">
        {!isView ? <OperationCard title="清空数据" description="删除当前对象中的全部数据，保留对象定义。"
          actionLabel="准备清空" actionTooltip={`TRUNCATE TABLE ${qualifiedName};`} tone="danger" disabled={disabled}
          onAction={() => setPendingDanger({ label: '确认清空表', sql: `TRUNCATE TABLE ${qualifiedName};`, successMessage: '表数据已清空' })} />
          : null}
        <OperationCard title={`删除${readableObjectType}`} description="删除对象定义及相关数据，此操作不可撤销。" actionLabel="准备删除" actionTooltip={dropSql} tone="danger" disabled={disabled}
          onAction={() => setPendingDanger({ label: '确认删除对象', sql: dropSql, successMessage: '对象已删除' })} />
      </div>
      {effectivePendingDanger ? <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4">
        <div className="text-sm font-black text-rose-800">{effectivePendingDanger.label}</div><div className="mt-1 text-xs font-semibold leading-5 text-rose-700">请核对目标对象和 SQL 后确认执行。</div>
        <pre className="mt-3 overflow-auto rounded-md bg-white p-3 text-xs font-semibold text-rose-900">{effectivePendingDanger.sql}</pre>
        <div className="mt-3 flex justify-end gap-2"><Button size="sm" onClick={() => { setPendingDanger(null); onQuickActionHandled?.(); }} disabled={disabled}>取消</Button>
          <Button size="sm" variant="primary" className="bg-rose-600 hover:bg-rose-700" disabled={disabled} onClick={() => executeSafe(effectivePendingDanger.sql, effectivePendingDanger.successMessage)}>确认执行</Button></div>
      </div> : null}
    </OperationSection>
  </div>;
}
