import { afterEach, expect, it, vi } from 'vitest';
import { downloadBlob } from './download';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function setup() {
  vi.useFakeTimers();
  const link = { href: '', download: '', click: vi.fn(), remove: vi.fn() };
  const appendChild = vi.fn();
  vi.stubGlobal('document', { createElement: () => link, body: { appendChild } });
  const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:download');
  const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  return { link, appendChild, create, revoke };
}

it('preserves contents and filename, attaches the link and defers URL cleanup', () => {
  const { link, appendChild, create, revoke } = setup();
  const blob = new Blob(['{"version":1}\n'], { type: 'application/json;charset=utf-8' });
  downloadBlob(blob, '作业.json');
  expect(create).toHaveBeenCalledExactlyOnceWith(blob);
  expect(appendChild).toHaveBeenCalledExactlyOnceWith(link);
  expect(link.href).toBe('blob:download');
  expect(link.download).toBe('作业.json');
  expect(link.click).toHaveBeenCalledOnce();
  expect(link.remove).toHaveBeenCalledOnce();
  expect(revoke).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:download');
});

it.each(['append', 'click'])('cleans up the link and URL when %s fails', (step) => {
  const { link, appendChild, revoke } = setup();
  const error = new Error('download failed');
  (step === 'append' ? appendChild : link.click).mockImplementation(() => { throw error; });
  expect(() => downloadBlob(new Blob(['data']), 'job.json')).toThrow(error);
  expect(link.remove).toHaveBeenCalledOnce();
  vi.runAllTimers();
  expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:download');
});
