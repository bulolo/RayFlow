import { LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui';

export function LicenseFeatureNotice({ feature, description, onViewStatus }: { feature: string; description?: string; onViewStatus?: () => void }) {
  return <div className="flex items-start justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900">
    <div className="flex min-w-0 items-start gap-3">
      <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
      <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><div className="text-sm font-bold">{feature}需要企业版授权</div><span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-[10px] font-bold text-amber-800">企业版功能</span></div><div className="mt-1 text-xs leading-5 text-amber-800">{description ?? '上传有效授权后即可使用。'}</div></div>
    </div>
    {onViewStatus ? <Button variant="secondary" onClick={onViewStatus} className="h-8 shrink-0 px-3 text-xs font-bold">查看授权状态</Button> : null}
  </div>;
}
