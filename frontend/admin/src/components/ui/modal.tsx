'use client';

import { Loader2, X } from 'lucide-react';
import { type ReactNode, useEffect, useEffectEvent, useId, useState } from 'react';
import { manageModalFocus } from './modal-focus';
import { ModalPortalContext } from './modal-portal-context';
import { createPortal } from 'react-dom';
import { toast } from '@/lib/toast';
import { Button } from './button';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';

export type ModalSize = 'sm' | 'compact' | 'narrow' | 'md' | 'lg' | 'xl' | 'wide' | 'fullscreen';

const modalSizeClass: Record<ModalSize, string> = {
  sm: 'max-w-sm',
  compact: 'max-w-md',
  narrow: 'max-w-lg',
  md: 'max-w-2xl',
  lg: 'max-w-3xl',
  xl: 'max-w-4xl',
  wide: 'max-w-6xl',
  fullscreen: 'h-[92vh] max-w-[96vw]',
};

export interface ModalProps {
  children: ReactNode;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  cancelLabel?: string;
  closeDisabled?: boolean;
  description?: string;
  showSubmit?: boolean;
  showFooter?: boolean;
  size?: ModalSize;
  placement?: 'center' | 'right';
  submitDisabled?: boolean;
  submitLabel?: string;
  submitLoading?: boolean;
  submitClassName?: string;
  title: string;
  titleExtra?: ReactNode;
  onSubmit?: () => void | Promise<void>;
  disabled?: boolean;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
  overlayClassName?: string;
}

export function Modal({
  children,
  cancelLabel = '取消',
  closeDisabled,
  description,
  onOpenChange,
  open,
  submitDisabled,
  submitLabel = '创建',
  submitLoading = false,
  submitClassName,
  size = 'md',
  placement = 'center',
  showFooter = true,
  showSubmit = true,
  title,
  titleExtra,
  onSubmit,
  disabled = false,
  className,
  headerClassName,
  bodyClassName,
  overlayClassName,
}: ModalProps) {
  const [dialogElement, setDialogElement] = useState<HTMLDivElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();
  const closeFromKeyboard = useEffectEvent(() => {
    if (!(closeDisabled ?? disabled)) onOpenChange(false);
  });
  useEffect(() => {
    if (!open || !dialogElement) return;
    return manageModalFocus(dialogElement, closeFromKeyboard);
  }, [open, dialogElement]);

  if (!open || typeof document === 'undefined') return null;
  const closeBlocked = closeDisabled ?? disabled;
  const submitBlocked = submitLoading || (submitDisabled ?? disabled);
  async function handleSubmit() {
    try {
      await onSubmit?.();
    } catch (error) {
      toast.error(getErrorMessage(error, '操作失败'));
    }
  }

  const modal = (
    <div
      className={cn(
        'fixed inset-0 z-[100] flex bg-slate-950/35 backdrop-blur-[4px]',
        overlayClassName,
        placement === 'right' ? 'items-stretch justify-end' : 'items-center justify-center p-2 sm:p-4',
      )}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !closeBlocked) {
          onOpenChange(false);
        }
      }}
    >
      <ModalPortalContext.Provider value={dialogElement}>
        <div
          ref={setDialogElement}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descriptionId : undefined}
          tabIndex={-1}
          className={cn(
            'flex max-h-[calc(100vh-2rem)] w-full flex-col overflow-hidden rounded-xl border border-border-subtle bg-white shadow-[var(--shadow-modal)]',
            modalSizeClass[size],
            placement === 'right' && 'h-dvh max-h-dvh rounded-none border-y-0 border-r-0 motion-safe:animate-in motion-safe:slide-in-from-right motion-safe:duration-200',
            className,
          )}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div
            className={cn(
              'flex shrink-0 items-start justify-between gap-4 border-b border-border-subtle bg-white px-4 py-4 sm:px-6',
              headerClassName,
            )}
          >
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <h2 id={titleId} className="truncate text-base font-bold text-foreground">
                  {title}
                </h2>
                {titleExtra}
              </div>
              {description ? (
                <p id={descriptionId} className="mt-1 text-sm font-medium leading-5 text-muted-foreground">
                  {description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="关闭"
              className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition hover:bg-slate-100 hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => onOpenChange(false)}
              disabled={closeBlocked}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className={cn('min-h-0 flex-1 overflow-y-auto p-4 sm:p-6', bodyClassName)}>{children}</div>
          {showFooter ? (
            <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border-subtle bg-slate-50/80 px-4 py-4 sm:px-6">
              <Button type="button" onClick={() => onOpenChange(false)} disabled={closeBlocked}>
                {cancelLabel}
              </Button>
              {showSubmit ? (
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => void handleSubmit()}
                  disabled={submitBlocked}
                  className={submitClassName}
                >
                  {submitLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {submitLabel}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </ModalPortalContext.Provider>
    </div>
  );

  return createPortal(modal, document.body);
}
