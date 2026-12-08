import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadWorkspaceObjectStorageObject } from '@/shared/api';
import { apiClient } from '@/shared/api/client';
import { TENANT_NAME_KEY, TENANT_SLUG_KEY } from '@/shared/tenant/storage';
import { useTenantStore } from '@/stores/tenant-store';

const originalDocument = globalThis.document;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useTenantStore.setState(useTenantStore.getInitialState());
  Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
});

describe('apiClient response contract', () => {
  it.each(['application/octet-stream', 'application/json'])('preserves %s attachments and sends the chosen workspace', async (contentType) => {
    useTenantStore.setState({ selectedTenantSlug: 'second-workspace' });
    const bytes = Uint8Array.of(0, 255, 128, 65);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(bytes, {
      headers: { 'Content-Type': contentType, 'Content-Disposition': 'attachment; filename="export.bin"' },
    }));

    const blob = await downloadWorkspaceObjectStorageObject({ path: 'outputs/export.bin' });

    expect(blob).toBeInstanceOf(Blob);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/resources/object-storage/objects/download?path=outputs%2Fexport.bin');
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('X-Tenant-Slug')).toBe('second-workspace');
  });

  it('unwraps a successful command with null data', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"code":0,"msg":"ok","data":null}'));
    await expect(apiClient('/api/jobs')).resolves.toBeNull();
  });

  it('keeps requests in the displayed workspace when another tab changes the stored selection', async () => {
    const storage = new Map([[TENANT_SLUG_KEY, 'alpha'], [TENANT_NAME_KEY, 'Alpha']]);
    vi.stubGlobal('window', { localStorage: { getItem: (key: string) => storage.get(key) ?? null } });
    useTenantStore.getState().hydrateTenantSelection();
    storage.set(TENANT_SLUG_KEY, 'beta');
    storage.set(TENANT_NAME_KEY, 'Beta');
    useTenantStore.getState().hydrateTenantSelection();

    Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: 'XSRF-TOKEN=token' } });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"code":0}'));
    await apiClient('/api/jobs', { method: 'POST', body: '{}' });

    expect(useTenantStore.getState()).toMatchObject({ selectedTenantSlug: 'alpha', selectedOrg: 'Alpha' });
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('X-Tenant-Slug')).toBe('alpha');
  });

  it.each([200, 409])('preserves the business code alongside HTTP status %d', async (status) => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('{"code":40901,"msg":"版本已变更","data":null}', { status }),
    );
    await expect(apiClient('/api/jobs')).rejects.toMatchObject({
      status, code: 40901, message: '版本已变更',
    });
  });

  it('preserves the execution ID of a failed submission', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('{"code":400,"msg":"提交失败"}', {
        status: 400,
        headers: { 'X-RayFlow-Execution-Id': '42' },
      }),
    );
    await expect(apiClient('/api/jobs/1:debug')).rejects.toMatchObject({
      code: 400, status: 400, executionId: 42,
    });
  });

  it('preserves structured SQL errors containing parser token names', async () => {
    const message = 'SQL parse failed. Was expecting one of: <IDENTIFIER>, <QUOTED_IDENTIFIER>';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      JSON.stringify({ code: 400, msg: message }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    ));
    await expect(apiClient('/api/resources/paimon')).rejects.toMatchObject({ status: 400, message });
  });

  it('replaces an HTML error page with the generic HTTP error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('<html><body>Bad request</body></html>', {
      status: 400, headers: { 'Content-Type': 'text/html' },
    }));
    await expect(apiClient('/api/resources/paimon')).rejects.toMatchObject({ status: 400, message: '请求参数不正确' });
  });

  it('preserves a cancelled request instead of reporting a network failure', async () => {
    const controller = new AbortController();
    const reason = new DOMException('Request cancelled', 'AbortError');
    controller.abort(reason);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(reason);
    await expect(apiClient('/api/jobs', { signal: controller.signal })).rejects.toBe(reason);
  });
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

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/auth/csrf', { credentials: 'include', cache: 'no-store' });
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

  it('shares initialization across concurrent mutations', async () => {
    const jar = { cookie: '' };
    Object.defineProperty(globalThis, 'document', { configurable: true, value: jar });
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const tokens: Array<string | null> = [];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (url === '/api/auth/csrf') {
        await pending;
        jar.cookie = 'XSRF-TOKEN=shared-token';
        return new Response('{}');
      }
      tokens.push(new Headers(init?.headers).get('X-XSRF-TOKEN'));
      return new Response('{"code":0}');
    });
    const first = apiClient('/api/jobs/1', { method: 'PUT', body: '{}' });
    const second = apiClient('/api/jobs/2', { method: 'PUT', body: '{}' });
    expect(fetchMock).toHaveBeenCalledOnce();
    release();
    await Promise.all([first, second]);
    expect(tokens).toEqual(['shared-token', 'shared-token']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('refreshes and retries a rejected mutation with the same body exactly once', async () => {
    const jar = { cookie: 'XSRF-TOKEN=stale' };
    Object.defineProperty(globalThis, 'document', { configurable: true, value: jar });
    const tokens: Array<string | null> = [];
    const bodies: Array<BodyInit | null | undefined> = [];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (url === '/api/auth/csrf') {
        jar.cookie = 'XSRF-TOKEN=fresh';
        return new Response('{}');
      }
      tokens.push(new Headers(init?.headers).get('X-XSRF-TOKEN'));
      bodies.push(init?.body);
      return tokens.length === 1
        ? new Response('{"code":403}', { status: 403, headers: { 'X-RayFlow-Error': 'CSRF_INVALID' } })
        : new Response('{"code":0,"data":{"id":5}}');
    });
    await expect(apiClient('/api/jobs/1/versions', { method: 'POST', body: '{"remark":"release"}' }))
      .resolves.toEqual({ id: 5 });
    expect(tokens).toEqual(['stale', 'fresh']);
    expect(bodies).toEqual(['{"remark":"release"}', '{"remark":"release"}']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('stops after a second CSRF rejection', async () => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: 'XSRF-TOKEN=token' } });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => url === '/api/auth/csrf'
      ? new Response('{}')
      : new Response('{"msg":"请求安全校验失败"}', { status: 403, headers: { 'X-RayFlow-Error': 'CSRF_INVALID' } }));
    await expect(apiClient('/api/jobs/1', { method: 'PUT', body: '{}' }))
      .rejects.toMatchObject({ status: 403, message: '请求安全校验失败' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('allows initialization again after a shared network failure', async () => {
    const jar = { cookie: '' };
    Object.defineProperty(globalThis, 'document', { configurable: true, value: jar });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('offline'));
    const outcomes = await Promise.allSettled([
      apiClient('/api/jobs/1', { method: 'PUT', body: '{}' }),
      apiClient('/api/jobs/2', { method: 'PUT', body: '{}' }),
    ]);
    expect(outcomes).toMatchObject([
      { status: 'rejected', reason: { status: 0 } },
      { status: 'rejected', reason: { status: 0 } },
    ]);
    expect(fetchMock).toHaveBeenCalledOnce();
    fetchMock.mockImplementationOnce(async () => {
      jar.cookie = 'XSRF-TOKEN=recovered';
      return new Response('{}');
    }).mockResolvedValueOnce(new Response('{"code":0}'));
    await expect(apiClient('/api/jobs/1', { method: 'PUT', body: '{}' })).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('shares token refresh across concurrent CSRF rejections', async () => {
    const jar = { cookie: 'XSRF-TOKEN=stale' };
    Object.defineProperty(globalThis, 'document', { configurable: true, value: jar });
    let release!: () => void;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (url === '/api/auth/csrf') {
        await pending;
        jar.cookie = 'XSRF-TOKEN=fresh';
        return new Response('{}');
      }
      return new Headers(init?.headers).get('X-XSRF-TOKEN') === 'stale'
        ? new Response('{"code":403}', { status: 403, headers: { 'X-RayFlow-Error': 'CSRF_INVALID' } })
        : new Response('{"code":0}');
    });
    const requests = Promise.all([
      apiClient('/api/jobs/1', { method: 'PUT', body: '{}' }),
      apiClient('/api/jobs/2', { method: 'PUT', body: '{}' }),
    ]);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    release();
    await requests;
    expect(fetchMock.mock.calls.filter(([url]) => url === '/api/auth/csrf')).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('does not replay after the workspace changes during refresh', async () => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: 'XSRF-TOKEN=token' } });
    useTenantStore.setState({ selectedTenantSlug: 'first' });
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('{}', { status: 403, headers: { 'X-RayFlow-Error': 'CSRF_INVALID' } }))
      .mockImplementationOnce(async () => {
        useTenantStore.setState({ selectedTenantSlug: 'second' });
        return new Response('{}');
      });
    await expect(apiClient('/api/jobs/1/versions', { method: 'POST', body: '{}' }))
      .rejects.toMatchObject({ message: '工作空间已切换，请在当前工作空间重新操作' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('X-Tenant-Slug')).toBe('first');
  });

  it.each([
    { headers: { 'X-XSRF-TOKEN': 'caller-owned' }, body: '{}' },
    { body: new ReadableStream() },
  ])('does not replay caller-managed tokens or streaming bodies: %j', async (init) => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: 'XSRF-TOKEN=token' } });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('{"msg":"请求安全校验失败"}', { status: 403, headers: { 'X-RayFlow-Error': 'CSRF_INVALID' } }),
    );
    await expect(apiClient('/api/jobs/1', { method: 'PUT', ...init }))
      .rejects.toMatchObject({ status: 403 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('never retries a real permission denial', async () => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: 'XSRF-TOKEN=token' } });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('{"msg":"无权访问当前工作空间"}', { status: 403 }),
    );
    await expect(apiClient('/api/jobs/1', { method: 'PUT', body: '{}' }))
      .rejects.toMatchObject({ status: 403, message: '无权访问当前工作空间' });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not retry an uncertain network failure', async () => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: 'XSRF-TOKEN=token' } });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(apiClient('/api/jobs/1/versions', { method: 'POST', body: '{}' }))
      .rejects.toMatchObject({ status: 0 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('reports login 401 without treating it as an expired session', async () => {
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { cookie: 'XSRF-TOKEN=test-token' } });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"code":401}', { status: 401 }));

    await expect(apiClient('/api/auth/login', { method: 'POST', body: '{}' }))
      .rejects.toMatchObject({ message: '账号或密码错误', status: 401 });
  });
});
