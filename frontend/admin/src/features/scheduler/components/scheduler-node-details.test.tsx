// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { SchedulerJobModeBadge } from './scheduler-job-mode-badge';
import { SchedulerJobLink } from './scheduler-job-link';

it('shows streaming and batch mode icons with accessible labels', () => {
  for (const [mode, label] of [['STREAMING', '流任务'], ['BATCH', '批任务'], [undefined, '模式未知']]) {
    expect(renderToStaticMarkup(createElement(SchedulerJobModeBadge, { mode }))).toContain(`aria-label="${label}"`);
  }
});

it('opens the bound development job in a separate tab', () => {
  const html = document.createElement('div');
  html.innerHTML = renderToStaticMarkup(createElement(SchedulerJobLink, { jobId: 23 }));
  const link = html.querySelector('a')!;
  expect(link.getAttribute('href')).toBe('/development?view=develop&jobId=23');
  expect(link.target).toBe('_blank');
  expect(link.rel).toBe('noopener noreferrer');
  for (const jobId of [undefined, 0, -1, NaN]) {
    expect(renderToStaticMarkup(createElement(SchedulerJobLink, { jobId }))).toBe('');
  }
});
