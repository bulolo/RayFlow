import { X } from 'lucide-react';
import { Button } from '@/components/ui';

export interface ModalProps {
  children: React.ReactNode;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  submitLabel?: string;
  title: string;
  onSubmit?: () => void | Promise<void>;
  disabled?: boolean;
}

export function Modal({
  children,
  onOpenChange,
  open,
  submitLabel = '创建',
  title,
  onSubmit,
  disabled = false,
}: ModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-[4px]">
      <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200/50 bg-white shadow-[0_20px_50px_rgba(15,23,42,0.12),0_1px_3px_rgba(15,23,42,0.02)] animate-in fade-in-50 zoom-in-95 duration-200">
        <div className="flex h-14 items-center justify-between border-b border-slate-100 px-6">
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
        <div className="p-6">{children}</div>
        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/30 px-6 py-4">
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
