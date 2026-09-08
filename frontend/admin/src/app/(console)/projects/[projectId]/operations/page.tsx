import { redirect } from 'next/navigation';

export default async function ProjectOperationsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  redirect(`/projects/${projectId}/development?view=ops`);
}
