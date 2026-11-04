import { Suspense } from 'react';
import { AuditLogPage } from '@/features/audit-logs/audit-log-page';

export default function Page() {
  return <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-slate-100" />}><AuditLogPage /></Suspense>;
}
