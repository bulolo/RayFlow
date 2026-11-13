// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { copyText } from './clipboard';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); document.body.innerHTML = ''; });

it('copies the exact text through the Clipboard API', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  expect(await copyText('rfk_full-key')).toBe(true);
  expect(writeText).toHaveBeenCalledWith('rfk_full-key');
  expect(document.querySelector('textarea')).toBeNull();
});

it('falls back when the Clipboard API is unavailable and restores focus', async () => {
  vi.stubGlobal('navigator', {});
  const focused = document.createElement('button'); document.body.append(focused); focused.focus();
  const exec = vi.fn(() => {
    expect(document.querySelector('textarea')?.value).toBe('rfk_full-key');
    return true;
  });
  Object.defineProperty(document, 'execCommand', { configurable: true, value: exec });
  expect(await copyText('rfk_full-key')).toBe(true);
  expect(exec).toHaveBeenCalledWith('copy');
  expect(document.activeElement).toBe(focused);
  expect(document.querySelector('textarea')).toBeNull();
});

it('falls back after permission rejection and reports failure if both methods fail', async () => {
  vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
  Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => false) });
  expect(await copyText('rfk_full-key')).toBe(false);
  expect(document.querySelector('textarea')).toBeNull();
});
