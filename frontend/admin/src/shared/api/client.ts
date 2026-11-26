import { useTenantStore } from '@/stores/tenant-store';

const BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? '';
const CSRF_COOKIE_NAME = 'XSRF-TOKEN';
const CSRF_HEADER_NAME = 'X-XSRF-TOKEN';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'TRACE']);
export const TENANT_HEADER = 'X-Tenant-Slug';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: number,
    public readonly executionId?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// Orval passes the wire error schema, while this adapter throws ApiError.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export type ErrorType<_Body> = ApiError;

function isHtmlText(text: string): boolean {
  return /<\/?[a-z][\s\S]*>/i.test(text) || text.trim().startsWith('<!DOCTYPE');
}

function httpErrorMessage(status: number, statusText?: string): string {
  const messages: Record<number, string> = {
    400: '请求参数不正确',
    401: '登录已失效，请重新登录',
    403: '没有权限执行该操作',
    404: '请求的资源不存在',
    408: '请求超时，请稍后重试',
    500: '服务器内部错误',
    502: '网关连接后端失败，请检查后端服务是否正常',
    503: '服务暂不可用，请稍后重试',
    504: '网关请求后端超时，请稍后重试',
  };
  return messages[status] ?? statusText ?? '请求失败';
}

function handleUnauthorized() {
  if (typeof window === 'undefined') return;
  if (window.location.pathname !== '/login') {
    window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname + window.location.search + window.location.hash)}`;
  }
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const prefix = `${name}=`;
  const entry = document.cookie.split('; ').find((cookie) => cookie.startsWith(prefix));
  return entry ? decodeURIComponent(entry.slice(prefix.length)) : null;
}

let csrfRequest: Promise<string> | null = null;

async function getCsrfToken(refresh = false): Promise<string> {
  if (csrfRequest) return csrfRequest;
  const existing = readCookie(CSRF_COOKIE_NAME);
  if (!refresh && existing) return existing;

  csrfRequest = initializeCsrfToken();
  try {
    return await csrfRequest;
  } finally {
    csrfRequest = null;
  }
}

async function initializeCsrfToken(): Promise<string> {
  const response = await fetchResponse('/api/auth/csrf', { cache: 'no-store' });
  if (!response.ok) {
    throw new ApiError(response.status, httpErrorMessage(response.status, response.statusText));
  }
  const token = readCookie(CSRF_COOKIE_NAME);
  if (!token) {
    throw new ApiError(0, '请求安全令牌未写入，请检查 Cookie 配置');
  }
  return token;
}

async function fetchResponse(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${BASE_URL}${url}`, { ...init, credentials: 'include' });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new ApiError(0, '服务暂不可用，请检查后端服务或网关配置');
  }
}

export async function apiClient<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const activeTenantSlug = useTenantStore.getState().selectedTenantSlug;
  const method = (init?.method ?? 'GET').toUpperCase();
  const managedCsrf = !SAFE_METHODS.has(method) && !headers.has(CSRF_HEADER_NAME);

  if (activeTenantSlug && !headers.has(TENANT_HEADER)) headers.set(TENANT_HEADER, activeTenantSlug);
  if (managedCsrf) {
    headers.set(CSRF_HEADER_NAME, await getCsrfToken());
  }
  if (init?.body !== undefined && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let response = await fetchResponse(url, { ...init, headers });

  // Only replay requests rejected by the CSRF filter before business code ran.
  // Permission denials and uncertain network failures must never be replayed.
  if (managedCsrf && response.status === 403 && response.headers.get('X-RayFlow-Error') === 'CSRF_INVALID'
      && !(typeof ReadableStream !== 'undefined' && init?.body instanceof ReadableStream)) {
    const token = await getCsrfToken(true);
    if (useTenantStore.getState().selectedTenantSlug !== activeTenantSlug) {
      throw new ApiError(0, '工作空间已切换，请在当前工作空间重新操作');
    }
    headers.set(CSRF_HEADER_NAME, token);
    response = await fetchResponse(url, { ...init, headers });
  }

  if (response.ok && /^attachment(?:\s*;|\s*$)/i.test(response.headers.get('Content-Disposition') ?? '')) {
    return (await response.blob()) as T;
  }

  let body: unknown = null;
  if (![204, 205, 304].includes(response.status)) {
    const text = await response.text();
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
  }

  const code = body && typeof body === 'object' && 'code' in body && typeof body.code === 'number'
    ? body.code
    : undefined;

  if (!response.ok) {
    if (response.status === 401) {
      if (url === '/api/auth/login') {
        throw new ApiError(response.status, '账号或密码错误', code);
      }
      handleUnauthorized();
      throw new ApiError(response.status, httpErrorMessage(response.status, response.statusText), code);
    }

    const rawMessage =
      body && typeof body === 'object' && 'msg' in body
        ? String((body as { msg: unknown }).msg)
        : body && typeof body === 'object' && 'message' in body
          ? String((body as { message: unknown }).message)
          : typeof body === 'string'
            ? body
            : response.statusText || '请求失败';
    const message = typeof rawMessage === 'string' && isHtmlText(rawMessage)
      ? httpErrorMessage(response.status, response.statusText)
      : rawMessage || httpErrorMessage(response.status, response.statusText);
    const executionId = Number(response.headers.get('X-RayFlow-Execution-Id'));
    throw new ApiError(response.status, message, code,
      Number.isSafeInteger(executionId) && executionId > 0 ? executionId : undefined);
  }

  if (code !== undefined) {
    const envelope = body as { msg?: string; message?: string; data?: unknown };
    if (code === 0) {
      return envelope.data as T;
    }
    const msg = envelope.msg || envelope.message || '操作失败';
    throw new ApiError(response.status, msg, code);
  }

  return body as T;
}

export const customFetch = apiClient;

export default apiClient;
