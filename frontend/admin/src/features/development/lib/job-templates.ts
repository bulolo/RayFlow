import type { FlinkJobTemplateResponse, JobRequest } from '@/shared/api';

export function templateMatchesJobType(template: FlinkJobTemplateResponse, jobType?: string) {
  return (template.jobType ?? 'SQL') === (jobType ?? 'SQL');
}

export function applyTemplateContent(job: JobRequest, template: FlinkJobTemplateResponse): JobRequest {
  if (!templateMatchesJobType(template, job.jobType)) return job;
  return { ...job, content: template.content ?? job.content };
}
