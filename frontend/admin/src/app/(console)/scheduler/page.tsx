import { Suspense } from 'react';
import { SchedulerPageClient } from './scheduler-page-client';

export default function SchedulerPage() {
  return (
    <Suspense fallback={null}>
      <SchedulerPageClient />
    </Suspense>
  );
}
