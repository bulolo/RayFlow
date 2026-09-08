import { Suspense } from 'react';
import { SchedulerPageClient } from '../../../scheduler/scheduler-page-client';
import { ProjectRouteBoundary } from '../project-route-boundary';

export default async function ProjectSchedulerPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <ProjectRouteBoundary projectId={Number(projectId)}>
      <Suspense fallback={null}><SchedulerPageClient /></Suspense>
    </ProjectRouteBoundary>
  );
}
