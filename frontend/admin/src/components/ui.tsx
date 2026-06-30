import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-transparent px-3.5 text-sm font-medium transition-colors duration-150 focus:outline-none focus:ring-2 focus:ring-primary/15 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/95',
        secondary: 'border-border-subtle bg-white text-slate-700 shadow-sm hover:bg-slate-50 hover:text-slate-900',
        ghost: 'border-transparent bg-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-950',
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
        'rounded-lg border border-border/80 bg-white shadow-sm',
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
    neutral: 'border border-slate-200 bg-slate-50 text-slate-600 ring-slate-500/10',
    success: 'border border-emerald-200 bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    warning: 'border border-amber-200 bg-amber-50 text-amber-700 ring-amber-600/20',
    danger: 'border border-rose-200 bg-rose-50 text-rose-700 ring-rose-600/20',
    info: 'border border-blue-200 bg-blue-50 text-blue-700 ring-blue-600/20',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset',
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
