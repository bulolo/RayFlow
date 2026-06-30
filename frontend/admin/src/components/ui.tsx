import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98]',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/95',
        secondary: 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900',
        ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-950',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  },
);

export function Button({
  className,
  variant,
  asChild,
  ...props
}: ComponentPropsWithoutRef<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={cn(buttonVariants({ variant }), className)} {...props} />;
}

export function Card({ className, ...props }: ComponentPropsWithoutRef<'section'>) {
  return (
    <section
      className={cn(
        'rounded-xl border border-slate-200/60 bg-white shadow-[0_2px_12px_-3px_rgba(15,23,42,0.04),0_4px_24px_-2px_rgba(15,23,42,0.02)] transition-all duration-300 ease-out',
        className,
      )}
      {...props}
    />
  );
}

export function Badge({
  className,
  tone = 'neutral',
  ...props
}: ComponentPropsWithoutRef<'span'> & {
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info';
}) {
  const tones = {
    neutral: 'bg-slate-100/80 text-slate-600 ring-slate-500/10 border border-slate-200/50',
    success: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 border border-emerald-200/30',
    warning: 'bg-amber-50/80 text-amber-800 ring-amber-600/20 border border-amber-200/30',
    danger: 'bg-rose-50 text-rose-700 ring-rose-600/20 border border-rose-200/30',
    info: 'bg-blue-50 text-blue-700 ring-blue-600/20 border border-blue-200/30',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset tracking-wide',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

export * from './ui/modal';
export * from './ui/toggle';
export * from './ui/field';
export * from './ui/textarea';
