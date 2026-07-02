import { CheckCircle2 } from 'lucide-react';

export function FloatingToast({
  message,
}: {
  message: string | null;
}) {
  if (!message) return null;

  return (
    <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-xs font-bold text-emerald-800 shadow-lg animate-in slide-in-from-bottom-4 duration-300">
      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
      <span>{message}</span>
    </div>
  );
}
