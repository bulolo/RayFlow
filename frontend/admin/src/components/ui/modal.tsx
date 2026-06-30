import { X } from 'lucide-react';
import { Button } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface ModalProps {
  children: React.ReactNode;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  submitLabel?: string;
  title: string;
  onSubmit?: () => void | Promise<void>;
  disabled?: boolean;
  className?: string;
  bodyClassName?: string;
}

export function Modal({
  children,
  onOpenChange,
  open,
  submitLabel = '创建',
  title,
  onSubmit,
  disabled = false,
  className,
  bodyClassName,
}: ModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/25 p-4 backdrop-blur-[4px]">
      <div className={cn('flex max-h-[calc(100vh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-border-subtle bg-white shadow-[var(--shadow-modal)]', className)}>
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-border-subtle px-6">
          <h2 className="text-sm font-bold text-slate-800">{title}</h2>
          <button
            aria-label="关闭"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            onClick={() => onOpenChange(false)}
            disabled={disabled}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className={cn('min-h-0 flex-1 overflow-y-auto p-6', bodyClassName)}>{children}</div>
        <div className="flex shrink-0 justify-end gap-2 border-t border-border-subtle bg-slate-50/50 px-6 py-4">
          <Button onClick={() => onOpenChange(false)} className="h-9 rounded-lg" disabled={disabled}>
            取消
          </Button>
          <Button
            variant="primary"
            className="h-9 rounded-lg"
            onClick={onSubmit}
            disabled={disabled}
          >
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
