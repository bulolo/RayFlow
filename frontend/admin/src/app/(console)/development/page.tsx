import { cookies } from 'next/headers';
import { DevelopmentPageClient } from './development-page-client';
import type { DevelopmentViewMode } from '@/features/development';

const DEVELOPMENT_VIEW_MODE_KEY = 'rayflow_development_view_mode';

export default async function DevelopmentPage() {
  const cookieStore = await cookies();
  const initialViewMode: DevelopmentViewMode = cookieStore.get(DEVELOPMENT_VIEW_MODE_KEY)?.value === 'develop' ? 'develop' : 'ops';

  return <DevelopmentPageClient initialViewMode={initialViewMode} />;
}
