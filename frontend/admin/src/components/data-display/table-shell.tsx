'use client';

import { Select } from '@/components/ui/select';

import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';

const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

export function TableShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('overflow-x-auto rounded-lg border border-border/80 bg-white shadow-sm', className)}>
      {children}
    </div>
  );
}

export function TableEmpty({
  colSpan,
  message = '暂无数据',
}: {
  colSpan: number;
  message?: string;
}) {
  return (
    <tr>
      <td className="px-5 py-12 text-center text-sm font-medium text-slate-400" colSpan={colSpan}>
        {message}
      </td>
    </tr>
  );
}

export function TableToolbar({
  action,
  searchExtra,
  onSearchChange,
  searchPlaceholder = '搜索',
  searchValue,
}: {
  action?: ReactNode;
  searchExtra?: ReactNode;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  searchValue: string;
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex w-full flex-wrap items-center gap-2 sm:max-w-2xl">
        <label className="relative w-full sm:max-w-sm sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={searchPlaceholder}
            className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition duration-150 focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
        </label>
        {searchExtra}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        {action}
      </div>
    </div>
  );
}

export function TablePagination({
  disabled,
  end,
  onPageChange,
  onPageSizeChange,
  page,
  pageCount,
  pageSize,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  start,
  total,
}: {
  disabled?: boolean;
  end: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  page: number;
  pageCount: number;
  pageSize: number;
  pageSizeOptions?: number[];
  start: number;
  total: number;
}) {
  const normalizedPageCount = Math.max(1, pageCount);

  return (
    <div className="flex min-h-12 flex-col gap-2 border-t border-border-subtle bg-white px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-slate-500">
        <span>
          显示 {total ? start : 0}-{end} 条，共 {total} 条
        </span>
        <label className="flex items-center gap-1.5">
          <span className="text-slate-400">每页</span>
          <Select
            aria-label="每页条数"
            value={String(pageSize)}
            onValueChange={(value) => onPageSizeChange(Number(value))}
            className="w-20 [&>button]:h-7 [&>button]:px-2 [&>button]:text-xs"
            disabled={disabled}
            options={pageSizeOptions.map((size) => ({ value: String(size), label: String(size) }))}
          />
          <span className="text-slate-400">条</span>
        </label>
      </div>
      <div className="flex items-center gap-2">
        <Button
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          variant="ghost"
          className="h-8 px-2.5 text-xs text-slate-500 disabled:opacity-40"
        >
          上一页
        </Button>
        <span className="min-w-10 rounded bg-slate-100 px-2 py-1 text-center text-xs font-semibold text-slate-500">
          {page} / {normalizedPageCount}
        </span>
        <Button
          disabled={disabled || page >= normalizedPageCount}
          onClick={() => onPageChange(Math.min(normalizedPageCount, page + 1))}
          variant="ghost"
          className="h-8 px-2.5 text-xs text-slate-500 disabled:opacity-40"
        >
          下一页
        </Button>
      </div>
    </div>
  );
}
