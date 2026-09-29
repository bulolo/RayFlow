import { describe, expect, it } from 'vitest';
import { applyTemplateContent, templateMatchesJobType } from './job-templates';

describe('job templates', () => {
  it('treats old templates as SQL and filters Shell separately', () => {
    expect(templateMatchesJobType({}, 'SQL')).toBe(true);
    expect(templateMatchesJobType({}, 'SHELL')).toBe(false);
    expect(templateMatchesJobType({ jobType: 'SHELL' }, 'SHELL')).toBe(true);
    expect(templateMatchesJobType({ jobType: 'SQL' }, 'JAR')).toBe(false);
  });
  it('only changes content, preserving server and job configuration', () => {
    const job = { jobName: 'demo', description: '', jobTags: '', jobType: 'SHELL', serverConnectionId: 7, jobGroup: 'learning', content: 'old' };
    expect(applyTemplateContent(job, { jobType: 'SHELL', content: 'hostname' })).toEqual({ ...job, content: 'hostname' });
    expect(applyTemplateContent(job, { jobType: 'SQL', content: 'select 1' })).toBe(job);
  });
});
