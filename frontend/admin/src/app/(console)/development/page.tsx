import { Suspense } from 'react';
import { DevelopmentPageClient } from './development-page-client';

export default function DevelopmentPage() {
  return (
    <Suspense fallback={<div className="h-80 animate-pulse rounded-xl border border-border bg-white" aria-label="开发运维页面加载中" />}>
      <DevelopmentPageClient />
    </Suspense>
  );
}
