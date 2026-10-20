import type { JobTemplateResponse, JobRequest } from '@/shared/api';

export function templateMatchesJobType(template: JobTemplateResponse, jobType?: string) {
  return (template.jobType ?? 'SQL') === (jobType ?? 'SQL');
}

export function applyTemplateContent(job: JobRequest, template: JobTemplateResponse): JobRequest {
  if (!templateMatchesJobType(template, job.jobType)) return job;
  return {
    ...job,
    content: template.content ?? job.content,
    mainClass: template.mainClass ?? job.mainClass,
    udfFunctionName: template.udfFunctionName ?? job.udfFunctionName,
  };
}
