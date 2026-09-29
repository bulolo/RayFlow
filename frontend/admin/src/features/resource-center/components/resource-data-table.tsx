'use client';

import { useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { Tooltip } from '@/components/ui';
export function SimpleTable({ columns, empty, rows }: { columns: string[]; empty: string; rows: Array<Array<string>> }) {
  if (!rows.length) {
    return <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">{empty}</div>;
  }

  return (
    <div className="w-full overflow-auto rounded-lg border border-border-subtle">
      <table className="w-full table-fixed text-left text-xs">
        <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
          <tr>{columns.map((column) => <th key={column} className="px-3 py-2 font-bold">{column}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border-subtle bg-white">
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((value, valueIndex) => <Tooltip key={valueIndex} asChild content={value}><td className="truncate px-3 py-2 font-medium text-slate-700">{value}</td></Tooltip>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ObjectTable({
  columns,
  columnLabels,
  rows,
  renderCell,
}: {
  columns: string[];
  columnLabels?: Record<string, string | undefined>;
  rows: Array<Record<string, unknown>>;
  renderCell?: (column: string, value: unknown, row: Record<string, unknown>) => ReactNode;
}) {
  const resolvedColumns = columns.length ? columns : Object.keys(rows[0] ?? {});
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({});
  const resizeRef = useRef<{ column: string; startX: number; startWidth: number } | null>(null);

  function startResize(event: ReactMouseEvent<HTMLDivElement>, column: string) {
    event.preventDefault();
    event.stopPropagation();
    const startWidth = columnWidths[column] ?? 160;
    resizeRef.current = { column, startX: event.clientX, startWidth };
    const handleMove = (moveEvent: MouseEvent) => {
      const resize = resizeRef.current;
      if (!resize) return;
      setColumnWidths((current) => ({
        ...current,
        [resize.column]: Math.max(96, resize.startWidth + moveEvent.clientX - resize.startX),
      }));
    };
    const stopResize = () => {
      resizeRef.current = null;
      document.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseup', stopResize);
    };
    document.addEventListener('mousemove', handleMove);
    document.addEventListener('mouseup', stopResize);
  }

  if (!rows.length) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-zinc-50 px-3 py-8 text-center text-xs font-semibold text-muted-foreground">
        暂无数据。
      </div>
    );
  }
  const tableWidth = resolvedColumns.length > 8 ? `${resolvedColumns.length * 10}rem` : '100%';

  return (
    <div className="w-full overflow-auto rounded-lg border border-border-subtle">
      <table className="table-fixed text-left text-xs" style={{ width: tableWidth }}>
        <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
          <tr>{resolvedColumns.map((column) => {
            const label = columnLabels?.[column]?.trim();
            return (
              <Tooltip key={column} asChild content={label ? `${label}（${column}）` : column}><th className="relative px-3 py-2 font-bold" style={{ width: columnWidths[column] ?? 160 }}>
                <div className="min-w-0 pr-2">
                  {label ? <><div className="truncate text-slate-700">{column}</div><div className="truncate text-[10px] font-medium text-slate-400">{label}</div></> : <div className="truncate">{column}</div>}
                </div>
                <div
                  aria-label={`调整列宽：${column}`}
                  className="absolute inset-y-0 right-0 w-1 cursor-col-resize touch-none hover:bg-primary/50"
                  onMouseDown={(event) => startResize(event, column)}
                />
              </th></Tooltip>
            );
          })}</tr>
        </thead>
        <tbody className="divide-y divide-border-subtle bg-white">
          {rows.map((row, index) => (
            <tr key={index}>
              {resolvedColumns.map((column) => {
                const customCell = renderCell?.(column, row[column], row);
                return customCell === undefined ? (
                  <Tooltip key={column} asChild content={formatCell(row[column])}><td className="truncate px-3 py-2 font-medium text-slate-700">
                    {formatCell(row[column])}
                  </td></Tooltip>
                ) : (
                  <td key={column} className="truncate px-3 py-2 font-medium text-slate-700">{customCell}</td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function formatCell(value: unknown) {
  if (value === null || value === undefined) return '-';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}
