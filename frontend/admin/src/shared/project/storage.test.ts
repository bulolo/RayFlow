import { afterEach, describe, expect, it } from 'vitest';
import { getStoredProjectId, persistProjectId } from '@/shared/project/storage';

const originalWindow = globalThis.window;

afterEach(() => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
});

describe('project selection storage', () => {
  it('keeps a separate recent project for every workspace', () => {
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: (key: string) => values.get(key) ?? null,
          setItem: (key: string, value: string) => values.set(key, value),
          removeItem: (key: string) => values.delete(key),
        },
      },
    });

    persistProjectId('default', 11);
    persistProjectId('dev', 23);

    expect(getStoredProjectId('default')).toBe(11);
    expect(getStoredProjectId('dev')).toBe(23);
  });

  it('ignores corrupted legacy values', () => {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { localStorage: { getItem: () => 'not-a-project' } },
    });

    expect(getStoredProjectId('default')).toBeNull();
  });
});
