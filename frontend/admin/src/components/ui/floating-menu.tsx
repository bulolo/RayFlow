'use client';

import {
  type ComponentPropsWithoutRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { useModalPortal } from './modal-portal-context';

type FloatingMenuAlign = 'start' | 'end';

interface FloatingMenuProps extends ComponentPropsWithoutRef<'div'> {
  align?: FloatingMenuAlign;
  children: ReactNode;
  menuRef?: RefObject<HTMLDivElement | null>;
  offset?: number;
  onClose: () => void;
  open: boolean;
  triggerRef: RefObject<HTMLElement | null>;
  width?: number;
}

export function FloatingMenu({
  align = 'start',
  children,
  className,
  menuRef,
  offset = 4,
  onClose,
  open,
  style,
  triggerRef,
  width,
  ...props
}: FloatingMenuProps) {
  const portalRoot = useModalPortal();
  const fallbackMenuRef = useRef<HTMLDivElement | null>(null);
  const effectiveMenuRef = menuRef ?? fallbackMenuRef;
  const [position, setPosition] = useState<{ left: number; top: number; width: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;

    function updatePosition() {
      const trigger = triggerRef.current;
      if (!trigger) return;

      const rect = trigger.getBoundingClientRect();
      const viewportPadding = 8;
      const menuWidth = width ?? rect.width;
      const menuHeight = Math.min(
        effectiveMenuRef.current?.offsetHeight ?? 0,
        window.innerHeight - viewportPadding * 2,
      );
      const rawLeft = align === 'end' ? rect.right - menuWidth : rect.left;
      const below = rect.bottom + offset;
      const top =
        below + menuHeight <= window.innerHeight - viewportPadding
          ? below
          : Math.max(viewportPadding, rect.top - offset - menuHeight);
      setPosition({
        left: Math.min(Math.max(rawLeft, viewportPadding), window.innerWidth - menuWidth - viewportPadding),
        top,
        width: menuWidth,
      });
    }

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [align, effectiveMenuRef, offset, open, triggerRef, width]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (effectiveMenuRef.current?.contains(target) || triggerRef.current?.contains(target)) {
        return;
      }
      onClose();
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        triggerRef.current?.focus();
        onClose();
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [effectiveMenuRef, onClose, open, triggerRef]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      ref={effectiveMenuRef}
      className={cn(
        'fixed z-[140] rounded-lg border border-border bg-white shadow-[0_16px_36px_rgba(15,23,42,0.18)]',
        className,
      )}
      style={{
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        visibility: position ? 'visible' : 'hidden',
        width: position?.width ?? width ?? 144,
        maxHeight: 'calc(100dvh - 16px)',
        ...style,
      }}
      {...props}
    >
      {children}
    </div>,
    portalRoot ?? document.body,
  );
}
