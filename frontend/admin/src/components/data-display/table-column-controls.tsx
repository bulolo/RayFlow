'use client';

import { Tooltip } from '@/components/ui';
import { type ReactNode, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronsUpDown } from 'lucide-react';
import { FloatingMenu } from '@/components/ui/floating-menu';

export type ColumnFilterOption<T extends string = string> = {
  key: T;
  label: string;
  icon?: ReactNode;
};

export type SortOrder = 'asc' | 'desc';

export function SortHeader<T extends string>({
  field,
  label,
  onChange,
  sortField,
  sortOrder,
}: {
  field: T;
  label: string;
  onChange: (field: T) => void;
  sortField: T;
  sortOrder: SortOrder;
}) {
  const active = field === sortField;
  const Icon = active ? (sortOrder === 'asc' ? ArrowUp : ArrowDown) : ChevronsUpDown;

  return (
    <button
      type="button"
      onClick={() => onChange(field)}
      className={`inline-flex items-center gap-1 rounded px-1 py-1 transition ${active ? 'text-primary' : 'text-slate-500 hover:text-slate-800'}`}
      aria-label={`${label}排序，${active ? (sortOrder === 'asc' ? '升序' : '降序') : '未启用'}`}
    >
      <span>{label}</span>
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

export function ColumnFilterHeader<T extends string>({
  activeValue,
  label,
  multiple = false,
  onChange,
  options,
}: {
  activeValue: T;
  label: string;
  multiple?: boolean;
  onChange: (value: T) => void;
  options: Array<ColumnFilterOption<T>>;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLDivElement>(null);
  const selectedValues = multiple && activeValue !== 'all' ? activeValue.split(',') as T[] : activeValue === 'all' ? [] : [activeValue];
  const activeOption = options.find((option) => option.key === selectedValues[0]);
  const filtered = selectedValues.length > 0;
  const selectedLabel = multiple && selectedValues.length > 1 ? `${selectedValues.length} 项` : activeOption?.label ?? '全部';

  return (
    <div ref={triggerRef} className="relative inline-flex">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-semibold transition ${
          filtered ? 'bg-primary/8 text-primary' : 'text-slate-500 hover:bg-white hover:text-slate-800'
        }`}
        aria-expanded={open}
        aria-label={`${label}筛选，当前${selectedLabel}`}
      >
        <span>{label}</span>
        {filtered ? <Tooltip asChild content={selectedLabel}><span className="max-w-28 truncate rounded bg-primary/10 px-1.5 py-0.5 text-[10px]">{selectedLabel}</span></Tooltip> : null}
        <ChevronDown className={`h-3.5 w-3.5 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      <FloatingMenu className="p-1.5" onClose={() => setOpen(false)} open={open} triggerRef={triggerRef} width={options.some((option) => option.icon) ? 168 : 144}>
        {options.map((option) => {
          const active = option.key === 'all' ? !filtered : selectedValues.includes(option.key);
          return (
            <button
              key={option.key}
              type="button"
              onClick={() => {
                if (multiple) {
                  if (option.key === 'all') {
                    onChange('all' as T);
                    setOpen(false);
                    return;
                  }
                  const next = active
                    ? selectedValues.filter((value) => value !== option.key)
                    : [...selectedValues, option.key];
                  onChange((next.length ? next.join(',') : 'all') as T);
                } else {
                  onChange(option.key);
                  setOpen(false);
                }
              }}
              className={`flex h-8 w-full items-center justify-between rounded-md px-2 text-xs font-semibold transition ${
                active ? 'bg-primary/8 text-primary' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Tooltip asChild content={option.label}>
                <span className="flex min-w-0 items-center gap-2">
                  {option.icon}
                  <span className="truncate">{option.label}</span>
                </span>
              </Tooltip>
              {active ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
            </button>
          );
        })}
      </FloatingMenu>
    </div>
  );
}
