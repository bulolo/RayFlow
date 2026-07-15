'use client';

import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { Button, Tooltip } from '@/components/ui';
import { cn } from '@/lib/utils';

interface ResourceActionButtonProps extends Omit<ComponentPropsWithoutRef<'button'>, 'children' | 'title'> {
  children: ReactNode;
  label: string;
  tone?: 'default' | 'danger';
}

export function ResourceActionButton({
  children,
  className,
  label,
  tone = 'default',
  ...props
}: ResourceActionButtonProps) {
  return (
    <Tooltip content={label}>
      <Button
        {...props}
        aria-label={label}
        className={className ?? 'h-7 w-7'}
        size="icon"
        variant="secondary"
      >
        <span className={cn('inline-flex text-muted-foreground', tone === 'danger' && 'text-rose-500')}>
          {children}
        </span>
      </Button>
    </Tooltip>
  );
}
