import { Suspense } from 'react';
import { cookies } from 'next/headers';
import { DevelopmentPageClient } from './development-page-client';
import { DEVELOPMENT_VIEW_MODE_KEY, normalizeViewMode, type DevelopmentViewMode } from '@/features/development/lib/view-mode';

type DevelopmentPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function DevelopmentPage({ searchParams }: DevelopmentPageProps) {
  const params = await searchParams;
  const cookieStore = await cookies();
  const urlViewMode = normalizeViewMode(params?.view);
  const initialViewMode: DevelopmentViewMode = urlViewMode ?? (cookieStore.get(DEVELOPMENT_VIEW_MODE_KEY)?.value === 'develop' ? 'develop' : 'ops');

  return (
    <Suspense fallback={null}>
      <DevelopmentPageClient initialViewMode={initialViewMode} />
    </Suspense>
  );
}
