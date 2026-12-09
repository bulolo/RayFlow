// @vitest-environment jsdom
'use client';

import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toWorkflowRequest } from '@/features/scheduler/api-adapters';
import type { Workflow } from '@/features/scheduler/types';
import { WorkflowConfigModal } from './scheduler-config-modals';

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.setSystemTime(new Date(2027, 0, 15, 10, 3, 17));
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Schedule({ cron, onSave }: { cron: string; onSave: (workflow: Workflow) => void }) {
  const [workflow, setWorkflow] = useState<Workflow>({
    id: 1, name: '库存汇总', cron, timezone: 'Asia/Shanghai', description: '', tags: '', period: '',
    status: 'ACTIVE', latestVersion: 'v1', latestExecutionStatus: 'UNKNOWN', nodeCount: 1,
    lastRunTime: '', nextRunTime: '', createdAt: '', updatedAt: '', executionMode: 'TOPOLOGY',
    failureStrategy: 'BLOCK_ALL', concurrentPolicy: 'SERIAL_RUNS', variables: [], alertRule: 'FAILED',
  });
  return (
    <WorkflowConfigModal mode="schedule" open workflow={workflow} channelsList={[]}
      onWorkflowChange={setWorkflow} onClose={() => {}} onSave={() => onSave(workflow)} />
  );
}

async function render(cron: string) {
  const save = vi.fn((workflow: Workflow) => toWorkflowRequest(workflow));
  await act(async () => root.render(<Schedule cron={cron} onSave={save} />));
  return save;
}

function saveButton() {
  return Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '保存并生效')!;
}

it('previews 31-day months, February and 30-day months and saves the original expression', async () => {
  const cron = '59 59 23 L * ?';
  const save = await render('0 0 4 1 * ?');
  const input = document.querySelector<HTMLInputElement>('input[placeholder="留空表示仅手动运行"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, cron);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const content = document.body.textContent;
  expect(content).toContain('2027-01-31 23:59:59');
  expect(content).toContain('2027-02-28 23:59:59');
  expect(content).toContain('2027-04-30 23:59:59');
  expect(saveButton().disabled).toBe(false);
  await act(async () => saveButton().click());
  expect(save.mock.results[0]?.value).toMatchObject({ cron, timezone: 'Asia/Shanghai' });
});

it('selects the month-end shortcut, previews it and saves its schedule', async () => {
  const save = await render('');
  const shortcut = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === '每月末 23:59')!;
  await act(async () => shortcut.click());

  expect(document.body.textContent).toContain('2027-01-31 23:59:00');
  expect(document.body.textContent).toContain('2027-02-28 23:59:00');
  expect(document.body.textContent).toContain('2027-04-30 23:59:00');
  expect(saveButton().disabled).toBe(false);
  await act(async () => saveButton().click());
  expect(save.mock.results[0]?.value).toMatchObject({
    cron: '0 59 23 L * ?',
    period: '每月末 23:59',
    timezone: 'Asia/Shanghai',
  });
});

it.each([
  ['59 23 L * ?', '2028-02-29 23:59:00'],
  ['59 59 23 L * ? *', '2028-02-29 23:59:59'],
])('previews leap day with %s', async (cron, time) => {
  vi.setSystemTime(new Date(2028, 1, 28, 20));
  await render(cron);
  expect(document.body.textContent).toContain(time);
  expect(saveButton().disabled).toBe(false);
});

it('includes an upcoming month-end trigger during the current minute', async () => {
  vi.setSystemTime(new Date(2027, 11, 31, 23, 59, 30));
  await render('59 59 23 L * ?');
  expect(document.body.textContent).toContain('2027-12-31 23:59:59');
  expect(document.body.textContent).toContain('2028-01-31 23:59:59');
});

it.each([
  ['0 */5 * * * ?', '2027-01-15 10:05:00'],
  ['0 1 * * ?', '2027-01-16 01:00:00'],
  ['0 0 9 ? * MON-FRI', '2027-01-18 09:00:00'],
  ['0 0 4 1 * ? *', '2027-02-01 04:00:00'],
])('preserves the existing preview and save behavior for %s', async (cron, firstRun) => {
  const save = await render(cron);
  expect(document.body.textContent).toContain(firstRun);
  expect(saveButton().disabled).toBe(false);
  await act(async () => saveButton().click());
  expect(save.mock.results[0]?.value).toMatchObject({ cron });
});

it.each(['', '0 0/5 * * * ?', '0 0/15 * * * ?'])('continues to save the existing preset %j', async (cron) => {
  const save = await render(cron);
  expect(saveButton().disabled).toBe(false);
  await act(async () => saveButton().click());
  expect(save.mock.results[0]?.value).toMatchObject({ cron });
});

it.each(['0 L 23 * * ?', '0 0 23 * * L'])('keeps an unsupported day marker disabled for %s', async (cron) => {
  const save = await render(cron);
  expect(document.body.textContent).toContain('Cron 表达式格式暂不支持');
  expect(saveButton().disabled).toBe(true);
  await act(async () => saveButton().click());
  expect(save).not.toHaveBeenCalled();
});
