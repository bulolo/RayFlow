'use client';

import {
  cloneElement,
  isValidElement,
  type FocusEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useEffect,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';

interface TooltipProps {
  asChild?: boolean;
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
const TOOLTIP_OPEN_EVENT = 'rayflow:tooltip-open';

export function Tooltip({
  asChild = false,
  children,
  className,
  content,
  side = 'bottom',
  tooltipClassName,
}: TooltipProps) {
  const [position, setPosition] = useState<TooltipPosition | null>(null);
  const [owner] = useState(() => Symbol('tooltip'));

  function hideTooltip() {
    setPosition(null);
  }

  useEffect(() => {
    const dismissOtherTooltip = (event: Event) => {
      if ((event as CustomEvent<symbol>).detail !== owner) setPosition(null);
    };
    window.addEventListener(TOOLTIP_OPEN_EVENT, dismissOtherTooltip);
    return () => window.removeEventListener(TOOLTIP_OPEN_EVENT, dismissOtherTooltip);
  }, [owner]);

  function showTooltip(target: HTMLElement) {
    if (content === undefined || content === null || content === false || content === '') return;
    window.dispatchEvent(new CustomEvent(TOOLTIP_OPEN_EVENT, { detail: owner }));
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

  if (asChild && isValidElement(children)) {
    const child = children as ReactElement<{
      'aria-label'?: string;
      className?: string;
      onBlur?: (event: FocusEvent<HTMLElement>) => void;
      onFocus?: (event: FocusEvent<HTMLElement>) => void;
      onMouseEnter?: (event: MouseEvent<HTMLElement>) => void;
      onMouseLeave?: (event: MouseEvent<HTMLElement>) => void;
    }>;
    return (
      <>
        {cloneElement(child, {
          'aria-label':
            child.props['aria-label'] ??
            (child.type === 'button' && typeof content === 'string' ? content : undefined),
          className: cn(child.props.className, className),
          onMouseEnter: (event) => {
            child.props.onMouseEnter?.(event);
            showTooltip(event.currentTarget);
          },
          onMouseLeave: (event) => {
            child.props.onMouseLeave?.(event);
            hideTooltip();
          },
          onFocus: (event) => {
            child.props.onFocus?.(event);
            showTooltip(event.currentTarget);
          },
          onBlur: (event) => {
            child.props.onBlur?.(event);
            hideTooltip();
          },
        })}
        {tooltip}
      </>
    );
  }

  return (
    <div
      className={cn('relative', className)}
      onMouseEnter={(event) => showTooltip(event.currentTarget)}
      onMouseLeave={hideTooltip}
      onFocus={(event) => showTooltip(event.currentTarget)}
      onBlur={hideTooltip}
    >
      {children}
      {tooltip}
    </div>
  );
}
