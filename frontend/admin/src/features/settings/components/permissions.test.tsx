// @vitest-environment jsdom
'use client';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPermissionPlan, type PermissionPlan } from '../lib/permission-model';
import { Permissions } from './permissions';

vi.mock('../hooks/use-permission-plan', () => ({ usePermissionPlan: () => {
  const [plan, setPlan] = useState(createPermissionPlan);
  return { plan, scopeKey: 'preview', update: (change: (plan: PermissionPlan) => PermissionPlan) => { setPlan(change); return true; } };
} }));
let root: Root;
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<Permissions />));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });
async function column(name: string) {
  const button = [...document.querySelectorAll<HTMLButtonElement>('[aria-label="权限栏目"] button')].find(item => item.textContent?.startsWith(name))!;
  await act(async () => button.click());
}
it('groups modules under one navigation column instead of repeated path labels', async () => {
  await column('资源中心');
  const legends = [...document.querySelectorAll('legend')].map(item => item.textContent);
  expect(legends).toContain('StarRocks');
  expect(legends).toContain('Flink JAR 资源');
  expect(legends).not.toContain('资源中心 / StarRocks');
  expect(legends).not.toContain('Shell 作业');
  await column('任务调度');
  expect([...document.querySelectorAll('legend')].map(item => item.textContent)).toEqual(['工作流']);
  expect(document.querySelector('[aria-label="工作流：导入与导出工作流"]')).not.toBeNull();
});
it('keeps action/read dependencies while switching columns', async () => {
  const read = document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：查看"]')!;
  await act(async () => read.click());
  const run = document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：运行与调试"]')!;
  await act(async () => run.click());
  expect(read.checked).toBe(true);
  await column('资源中心'); await column('开发运维');
  expect(document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：运行与调试"]')!.checked).toBe(true);
  await act(async () => document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：查看"]')!.click());
  expect(document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：运行与调试"]')!.checked).toBe(false);
});

it('keeps each role independent and reports the selected role accessibly', async () => {
  const admin = document.querySelector<HTMLButtonElement>('[aria-label="选择角色 管理员"]')!;
  await act(async () => admin.click());
  expect(admin.getAttribute('aria-pressed')).toBe('true');
  await act(async () => document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：查看"]')!.click());
  await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="选择角色 只读观察员"]')!.click());
  expect(document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：查看"]')!.checked).toBe(true);
  expect(document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：运行与调试"]')!.checked).toBe(false);
  await act(async () => admin.click());
  expect(document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：查看"]')!.checked).toBe(false);
});

it('clears search on column changes without modifying hidden permissions', async () => {
  const search = document.querySelector<HTMLInputElement>('[aria-label="查找当前栏目权限"]')!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '不存在的操作');
  await act(async () => search.dispatchEvent(new Event('input', { bubbles: true })));
  expect(document.querySelectorAll('fieldset')).toHaveLength(0);
  await column('资源中心');
  expect(search.value).toBe('');
  expect(document.querySelector('legend')?.textContent).toBe('Flink 运行时');
  await column('开发运维');
  expect(document.querySelector<HTMLInputElement>('[aria-label="Shell 作业：查看"]')!.checked).toBe(true);
});
