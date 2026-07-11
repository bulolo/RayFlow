import type { ComponentPropsWithoutRef } from 'react';

export interface FieldProps extends ComponentPropsWithoutRef<'input'> {
  error?: string;
  hint?: string;
  label: string;
  placeholder?: string;
  type?: string;
}

export function Field({ error, hint, label, placeholder, required, type = 'text', ...props }: FieldProps) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
        {label}
        {required ? <span className="text-rose-500">*</span> : null}
      </span>
      <input
        aria-invalid={Boolean(error)}
        className="h-9 w-full rounded-lg border border-border bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10 disabled:opacity-50 aria-[invalid=true]:border-rose-300 aria-[invalid=true]:focus:border-rose-400 aria-[invalid=true]:focus:ring-rose-100"
        placeholder={placeholder}
        required={required}
        type={type}
        {...props}
      />
      {error ? <span className="mt-1.5 block text-[11px] font-medium text-rose-600">{error}</span> : null}
      {!error && hint ? <span className="mt-1.5 block text-[11px] leading-5 text-muted-foreground">{hint}</span> : null}
    </label>
  );
}
