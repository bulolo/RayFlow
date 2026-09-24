// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SelectField } from './select';

let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

it('selects an empty-string option using the shared popup and closes on selection and Escape', async () => {
  const onValueChange = vi.fn();
  await act(async () => root.render(<SelectField label="Partition" value="0" onValueChange={onValueChange}
    options={[{ value: '', label: 'All partitions' }, { value: '0', label: '0' }]} />));
  expect(document.querySelector('select')).toBeNull();
  const trigger = document.querySelector<HTMLButtonElement>('button[aria-label="Partition"]')!;
  await act(async () => trigger.click());
  expect(trigger.getAttribute('aria-expanded')).toBe('true');
  await act(async () => document.querySelector<HTMLButtonElement>('[role="option"]')!.click());
  expect(onValueChange).toHaveBeenCalledWith('');
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  await act(async () => trigger.click());
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  expect(document.querySelector('[role="listbox"]')).toBeNull();
});

it('does not open when disabled', async () => {
  await act(async () => root.render(<SelectField label="目标连接" disabled value="1" onValueChange={vi.fn()}
    options={[{ value: '1', label: 'StarRocks' }]} />));
  const trigger = document.querySelector<HTMLButtonElement>('button[aria-label="目标连接"]')!;
  expect(trigger.disabled).toBe(true);
  await act(async () => trigger.click());
  expect(document.querySelector('[role="listbox"]')).toBeNull();
});
