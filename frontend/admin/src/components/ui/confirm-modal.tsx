import type React from 'react';

import { Modal, type ModalSize } from './modal';

export interface ConfirmModalProps {
  confirmLabel?: string;
  confirmDisabled?: boolean;
  description: React.ReactNode;
  loading?: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  open: boolean;
  title: string;
  tone?: 'default' | 'danger';
  size?: ModalSize;
  className?: string;
}

export function ConfirmModal({
  confirmLabel = '确认',
  confirmDisabled,
  description,
  loading = false,
  onClose,
  onConfirm,
  open,
  title,
  tone = 'default',
  size = 'sm',
  className,
}: ConfirmModalProps) {
  if (!open) return null;

  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      title={title}
      submitLabel={confirmLabel}
      submitLoading={loading}
      submitDisabled={confirmDisabled}
      closeDisabled={loading}
      submitClassName={tone === 'danger' ? 'border-rose-750 bg-rose-600 text-white hover:bg-rose-500 hover:text-white' : undefined}
      onSubmit={onConfirm}
      size={size}
      className={className}
      bodyClassName="px-6 py-5"
    >
      <div className="text-sm leading-relaxed text-muted-foreground">{description}</div>
    </Modal>
  );
}
