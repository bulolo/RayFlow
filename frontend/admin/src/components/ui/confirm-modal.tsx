import type React from 'react';

import { Button } from './button';

export interface ConfirmModalProps {
  confirmLabel?: string;
  description: React.ReactNode;
  onClose: () => void;
  onConfirm: () => void;
  open: boolean;
  title: string;
  tone?: 'default' | 'danger';
}

export function ConfirmModal({
  confirmLabel = '确认',
  description,
  onClose,
  onConfirm,
  open,
  title,
  tone = 'default',
}: ConfirmModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/25 p-4 backdrop-blur-[4px] animate-in fade-in duration-200">
      <div className="w-full max-w-sm rounded-xl border border-border-subtle bg-white p-6 shadow-modal animate-in zoom-in-95 duration-200">
        <h3 className="text-base font-bold text-foreground">{title}</h3>
        <div className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</div>
        <div className="mt-5 flex justify-end gap-2.5">
          <Button onClick={onClose} variant="secondary" size="sm">
            取消
          </Button>
          <Button
            onClick={onConfirm}
            variant="primary"
            size="sm"
            className={tone === 'danger' ? 'border-rose-750 bg-rose-600 text-white hover:bg-rose-500 hover:text-white' : undefined}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
