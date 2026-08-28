'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { SchedulerWorkspace } from '@/features/scheduler';
import { useTenantStore } from '@/stores/tenant-store';

export function SchedulerPageClient() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedTenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const initializedRef = useRef(false);
  const [workspaceTenantSlug, setWorkspaceTenantSlug] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedTenantSlug) return;
    if (!initializedRef.current) {
      initializedRef.current = true;
      const initializeTimer = window.setTimeout(() => setWorkspaceTenantSlug(selectedTenantSlug), 0);
      return () => window.clearTimeout(initializeTimer);
    }
    if (workspaceTenantSlug === selectedTenantSlug) return;

    const params = new URLSearchParams(searchParams.toString());
    const hasWorkflowSelection = params.has('mode') || params.has('workflowId');
    if (hasWorkflowSelection) {
      params.delete('mode');
      params.delete('workflowId');
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
      return;
    }
    const switchTimer = window.setTimeout(() => setWorkspaceTenantSlug(selectedTenantSlug), 0);
    return () => window.clearTimeout(switchTimer);
  }, [pathname, router, searchParams, selectedTenantSlug, workspaceTenantSlug]);

  if (!selectedTenantSlug || workspaceTenantSlug !== selectedTenantSlug) return null;
  return <SchedulerWorkspace key={workspaceTenantSlug} />;
}
