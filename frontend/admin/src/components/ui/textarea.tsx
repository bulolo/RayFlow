import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

export interface TextareaProps extends ComponentPropsWithoutRef<'textarea'> {
  error?: string;
  hint?: string;
  label: string;
}

export function Textarea({ className, error, hint, label, required, ...props }: TextareaProps) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
        {required ? <span className="text-rose-500">*</span> : null}
      </span>
      <textarea
        aria-invalid={Boolean(error)}
        className={cn(
          'min-h-28 w-full rounded-lg border border-border bg-white px-3 py-2.5 text-sm leading-6 outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:opacity-50 aria-[invalid=true]:border-rose-300 aria-[invalid=true]:focus:border-rose-400 aria-[invalid=true]:focus:ring-rose-100',
          className,
        )}
        required={required}
        {...props}
      />
      {error ? <span className="mt-1.5 block text-[11px] font-medium text-rose-600">{error}</span> : null}
      {!error && hint ? <span className="mt-1.5 block text-[11px] leading-5 text-muted-foreground">{hint}</span> : null}
    </label>
  );
}
