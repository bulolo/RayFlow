import { expect, it } from 'vitest';
import { emptyJobForm, formFromJob } from './job-forms';

it('keeps saved recipients when opening a job and clears them for new jobs', () => {
  expect(formFromJob({ id: 1, jobType: 'SQL', alertRecipients: 'owner-a,owner-b' }).alertRecipients).toBe('owner-a,owner-b');
  expect(formFromJob({ id: 2, jobType: 'SHELL' }).alertRecipients).toBe('');
  expect(emptyJobForm().alertRecipients).toBe('');
});
