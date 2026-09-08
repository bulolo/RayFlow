import { Suspense } from 'react';
import { DevelopmentPageClient } from '../../../development/development-page-client';
import { ProjectRouteBoundary } from '../project-route-boundary';

export default async function ProjectDevelopmentPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <ProjectRouteBoundary projectId={Number(projectId)}>
      <Suspense fallback={null}><DevelopmentPageClient /></Suspense>
    </ProjectRouteBoundary>
  );
}
