'use client';

import { Check, ChevronDown, Search } from 'lucide-react';
import {
  type ComponentPropsWithoutRef,
  type ReactNode,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { cn } from '@/lib/utils';
import { FloatingMenu } from '@/components/ui/floating-menu';

export interface SelectOption {
  label: string;
  value: string;
  icon?: ReactNode;
}

interface SelectProps {
  'aria-label'?: string;
  className?: string;
  disabled?: boolean;
  emptyText?: string;
  loading?: boolean;
  loadingText?: string;
  onSearchChange?: (value: string) => void;
  onValueChange: (value: string) => void;
  stopPointerPropagation?: boolean;
  triggerClassName?: string;
  iconClassName?: string;
  options: SelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  searchValue?: string;
  value?: string;
}

export interface SelectFieldProps extends Omit<ComponentPropsWithoutRef<'button'>, 'onChange' | 'value'> {
  onSearchChange?: SelectProps['onSearchChange'];
  searchPlaceholder?: SelectProps['searchPlaceholder'];
  searchValue?: SelectProps['searchValue'];
  disabled?: boolean;
  error?: string;
  hint?: string;
  label: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  required?: boolean;
  value?: string;
}

export function Select({
  'aria-label': ariaLabel,
  className,
  disabled,
  emptyText = '暂无选项',
  loading = false,
  loadingText = '正在搜索...',
  onSearchChange,
  onValueChange,
  stopPointerPropagation = false,
  triggerClassName,
  iconClassName,
  options,
  placeholder = '请选择',
  searchPlaceholder = '搜索',
  searchValue = '',
  value,
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listboxRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selectedOption = useMemo(
    () => options.find((option) => option.value === value),
    [options, value],
  );

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <button
        type="button"
        aria-label={ariaLabel}
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onPointerDown={stopPointerPropagation ? (event) => event.stopPropagation() : undefined}
        className={cn(
          'flex h-9 w-full items-center justify-between rounded-lg border border-border bg-white px-3 text-left text-sm outline-none transition duration-200',
          'focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:cursor-not-allowed disabled:opacity-50',
          open && 'border-primary ring-4 ring-primary/10',
          triggerClassName,
        )}
      >
        <span className={cn('flex min-w-0 items-center gap-2', selectedOption ? 'text-slate-900' : 'text-slate-400')}>
          {selectedOption?.icon}
          <span className="truncate">{selectedOption?.label ?? placeholder}</span>
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-400 transition', open && 'rotate-180', iconClassName)} />
      </button>

      <FloatingMenu
        id={listboxId}
        role="listbox"
        className="max-h-72 overflow-y-auto p-1"
        menuRef={listboxRef}
        onClose={() => setOpen(false)}
        open={open}
        triggerRef={containerRef}
      >
          {onSearchChange ? (
            <div className="sticky top-0 z-10 bg-white p-1">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={searchValue}
                  onChange={(event) => onSearchChange(event.target.value)}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === 'Enter') {
                      event.preventDefault();
                    }
                  }}
                  placeholder={searchPlaceholder}
                  className="h-8 w-full rounded-md border border-border bg-white pl-8 pr-2 text-xs font-medium placeholder-slate-400 outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
              </div>
            </div>
          ) : null}

          {loading ? (
            <div className="px-2.5 py-2 text-xs font-medium text-muted-foreground">{loadingText}</div>
          ) : null}
          {!loading && options.length === 0 ? (
            <div className="px-2.5 py-2 text-xs font-medium text-muted-foreground">{emptyText}</div>
          ) : null}
          {!loading && options.map((option) => {
            const active = option.value === value;
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={active}
                onPointerDown={stopPointerPropagation ? (event) => event.stopPropagation() : undefined}
                onClick={() => {
                  onValueChange(option.value);
                  setOpen(false);
                }}
                className={cn(
                  'flex h-9 w-full items-center justify-between rounded-md px-2.5 text-left text-sm transition',
                  active ? 'bg-primary/8 text-primary' : 'text-slate-700 hover:bg-slate-50',
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {option.icon}
                  <span className="truncate">{option.label}</span>
                </span>
                {active && <Check className="h-4 w-4 shrink-0" />}
              </button>
            );
          })}
      </FloatingMenu>
    </div>
  );
}

export function SelectField({
  onSearchChange,
  searchPlaceholder,
  searchValue,
  disabled,
  error,
  hint,
  label,
  onValueChange,
  options,
  placeholder,
  required,
  value,
  ...props
}: SelectFieldProps) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
        {required ? <span className="text-rose-500">*</span> : null}
      </span>
      <Select
        onSearchChange={onSearchChange}
        searchPlaceholder={searchPlaceholder}
        searchValue={searchValue}
        aria-label={label}
        className={props.className}
        disabled={disabled}
        onValueChange={onValueChange}
        options={options}
        placeholder={placeholder}
        value={value}
      />
      {error ? <span className="mt-1.5 block text-[11px] font-medium text-rose-600">{error}</span> : null}
      {!error && hint ? <span className="mt-1.5 block text-[11px] leading-5 text-muted-foreground">{hint}</span> : null}
    </label>
  );
}
