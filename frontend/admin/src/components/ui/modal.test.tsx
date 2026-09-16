// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Modal } from './modal';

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

it('connects dialog title and description and respects changed closeDisabled', async () => {
  const onOpenChange = vi.fn();
  const render = (closeDisabled: boolean) =>
    act(async () => {
      root.render(
        <Modal open onOpenChange={onOpenChange} title="编辑" description="说明" closeDisabled={closeDisabled}>
          内容
        </Modal>,
      );
    });
  await render(true);
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.getAttribute('aria-modal')).toBe('true');
  expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe('编辑');
  expect(document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent).toBe('说明');
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  });
  expect(onOpenChange).not.toHaveBeenCalled();
  await render(false);
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
  });
  expect(onOpenChange).toHaveBeenCalledWith(false);
});
