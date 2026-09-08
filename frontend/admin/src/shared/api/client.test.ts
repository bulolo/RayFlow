import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/shared/api/client';

const originalDocument = globalThis.document;
const originalWindow = globalThis.window;

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: originalWindow });
});

describe('apiClient CSRF protection', () => {
  it('initializes and submits a CSRF token for unsafe methods', async () => {
    const cookieJar = { value: '' };
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        get cookie() { return cookieJar.value; },
        set cookie(value: string) { cookieJar.value = value; },
      },
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockImplementationOnce(async () => {
        cookieJar.value = 'XSRF-TOKEN=test-token';
        return new Response('{}', { status: 200 });
      })
      .mockResolvedValueOnce(new Response('{"code":0,"data":{"ok":true}}', { status: 200 }));

    await expect(apiClient<{ ok: boolean }>('/api/jobs', { method: 'POST', body: '{}' }))
      .resolves.toEqual({ ok: true });

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/auth/csrf', { credentials: 'include' });
    const mutationInit = fetchMock.mock.calls[1]?.[1];
    expect(new Headers(mutationInit?.headers).get('X-XSRF-TOKEN')).toBe('test-token');
  });

  it('does not initialize CSRF for safe methods', async () => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: '' } });
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{"code":0,"data":[]}', { status: 200 }));

    await apiClient('/api/jobs');

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/jobs');
  });

  it('sends the project selected for the current workspace', async () => {
    const values = new Map([
      ['rf_tenant_slug', 'dev'],
      ['rf_project_id:dev', '23'],
    ]);
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { localStorage: { getItem: (key: string) => values.get(key) ?? null } },
    });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: '' } });
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{"code":0,"data":[]}', { status: 200 }));

    await apiClient('/api/jobs');

    const headers = new Headers(fetchMock.mock.calls[0]?.[1]?.headers);
    expect(headers.get('X-Tenant-Slug')).toBe('dev');
    expect(headers.get('X-Project-Id')).toBe('23');
  });

  it('reports login 401 without treating it as an expired session', async () => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: 'XSRF-TOKEN=test-token' } });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"code":401}', { status: 401 }));

    await expect(apiClient('/api/auth/login', { method: 'POST', body: '{}' }))
      .rejects.toMatchObject({ message: '用户名或密码错误', status: 401 });
  });
});
