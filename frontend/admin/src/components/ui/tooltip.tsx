'use client';

import type { ReactNode } from 'react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

interface TooltipProps {
  children: ReactNode;
  className?: string;
  content: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  tooltipClassName?: string;
}

interface TooltipPosition {
  left: number;
  top: number;
  transform: string;
}

const TOOLTIP_GAP = 8;

export function Tooltip({
  children,
  className,
  content,
  side = 'bottom',
  tooltipClassName,
}: TooltipProps) {
  const [position, setPosition] = useState<TooltipPosition | null>(null);

  function showTooltip(target: HTMLElement) {
    const rect = target.getBoundingClientRect();
    if (side === 'top') {
      setPosition({
        left: rect.left + rect.width / 2,
        top: rect.top - TOOLTIP_GAP,
        transform: 'translate(-50%, -100%)',
      });
      return;
    }
    if (side === 'right') {
      setPosition({
        left: rect.right + TOOLTIP_GAP,
        top: rect.top + rect.height / 2,
        transform: 'translateY(-50%)',
      });
      return;
    }
    if (side === 'left') {
      setPosition({
        left: rect.left - TOOLTIP_GAP,
        top: rect.top + rect.height / 2,
        transform: 'translate(-100%, -50%)',
      });
      return;
    }
    setPosition({
      left: rect.left + rect.width / 2,
      top: rect.bottom + TOOLTIP_GAP,
      transform: 'translateX(-50%)',
    });
  }

  const tooltip = position && typeof document !== 'undefined'
    ? createPortal(
        <div
          className="pointer-events-none fixed z-[200]"
          style={{
            left: position.left,
            top: position.top,
            transform: position.transform,
          }}
        >
          <div className={cn('whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-[11px] font-medium text-white shadow-lg', tooltipClassName)}>
            {content}
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <div
      className={cn('relative', className)}
      onMouseEnter={(event) => showTooltip(event.currentTarget)}
      onMouseLeave={() => setPosition(null)}
      onFocus={(event) => showTooltip(event.currentTarget)}
      onBlur={() => setPosition(null)}
    >
      {children}
      {tooltip}
    </div>
  );
}
