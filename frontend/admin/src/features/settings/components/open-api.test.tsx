// @vitest-environment jsdom
'use client';

import { act, type ComponentProps, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OpenApiSettings } from './open-api';

const mocks = vi.hoisted(() => ({ create: vi.fn(), config: vi.fn(), copy: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn(), slug: 'dev', manage: true }));
vi.mock('@/shared/api', () => ({ ApiError: class extends Error {}, getOpenApiConfig: mocks.config, createOpenApiKey: mocks.create, revokeOpenApiKey: vi.fn(), setOpenApiEnabled: vi.fn() }));
vi.mock('@/stores/tenant-store', () => ({ useTenantStore: () => mocks.slug }));
vi.mock('@/shared/auth/workspace-permissions', () => ({ useWorkspacePermissions: () => ({ data: {} }), hasWorkspacePermission: () => mocks.manage }));
vi.mock('@/lib/clipboard', () => ({ copyText: mocks.copy }));
vi.mock('@/lib/toast', () => ({ toast: { success: mocks.success, error: mocks.error, warning: mocks.warning } }));
vi.mock('@/components/ui', () => ({
  Button: (props: ComponentProps<'button'>) => <button {...props} />,
  ConfirmModal: () => null,
  SectionCard: ({ children }: { children: ReactNode }) => <section>{children}</section>,
  SectionHeader: () => null,
  SectionRow: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/license-feature-notice', () => ({ LicenseFeatureNotice: () => null }));

let root: Root;
const fullKey = 'rfk_test-generated-full-key-0123456789';
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks.slug = 'dev'; mocks.manage = true;
  mocks.config.mockReset().mockResolvedValue({ workspaceSlug: 'dev', enabled: true, keys: [{ id: 1, keyName: '历史密钥', keyPrefix: 'rfk_prefix' }] });
  mocks.create.mockReset().mockResolvedValue({ id: 2, keyName: '迁移', apiKey: fullKey });
  mocks.copy.mockReset().mockResolvedValue(true);
  mocks.success.mockClear(); mocks.error.mockClear(); mocks.warning.mockClear();
  const container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<OpenApiSettings />));
});
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = ''; vi.unstubAllGlobals(); });

async function create() {
  await act(async () => {
    const input = document.querySelector<HTMLInputElement>('input[placeholder="例如：生产差异对比"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '迁移');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const button = Array.from(document.querySelectorAll('button')).find((item) => item.textContent?.includes('生成访问密钥'))!;
  await act(async () => button.click());
}
async function copy() {
  const button = Array.from(document.querySelectorAll('button')).find((item) => item.textContent?.includes('复制完整密钥'))!;
  await act(async () => button.click());
}

it('shows and copies the full new key with success feedback', async () => {
  await create();
  expect(document.querySelector<HTMLTextAreaElement>('[aria-label="新建访问密钥"]')?.value).toBe(fullKey);
  await copy();
  expect(mocks.copy).toHaveBeenCalledWith(fullKey);
  expect(mocks.success).toHaveBeenCalledWith('密钥已复制');
});

it('selects the key for manual copying when automatic copying fails', async () => {
  mocks.copy.mockResolvedValue(false);
  await create(); await copy();
  const input = document.querySelector<HTMLTextAreaElement>('[aria-label="新建访问密钥"]')!;
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe(fullKey.length);
  expect(mocks.error).toHaveBeenCalledWith(expect.stringContaining('自动复制失败'));
});

it('keeps the newly generated key when refreshing the list fails', async () => {
  mocks.config.mockRejectedValueOnce(new Error('刷新失败'));
  await create();
  expect(document.querySelector<HTMLTextAreaElement>('[aria-label="新建访问密钥"]')?.value).toBe(fullKey);
  expect(mocks.error).not.toHaveBeenCalled();
  expect(mocks.warning).toHaveBeenCalled();
});

it('does not show a key created in the previous workspace after switching', async () => {
  let resolveCreate!: (value: unknown) => void;
  mocks.create.mockImplementationOnce(() => new Promise((resolve) => { resolveCreate = resolve; }));
  await create();
  mocks.slug = 'prod';
  mocks.config.mockResolvedValue({ workspaceSlug: 'prod', enabled: true, keys: [] });
  await act(async () => root.render(<OpenApiSettings />));
  await act(async () => resolveCreate({ id: 2, keyName: '迁移', apiKey: fullKey }));
  expect(document.querySelector('[aria-label="新建访问密钥"]')).toBeNull();
});

it('shows and copies the full saved key when opening the page again', async () => {
  mocks.config.mockResolvedValue({ workspaceSlug: 'dev', enabled: true, keys: [{ id: 2, keyName: '迁移', keyPrefix: 'rfk_test', apiKey: fullKey }] });
  mocks.slug = 'other';
  await act(async () => root.render(<OpenApiSettings />));
  mocks.slug = 'dev';
  await act(async () => root.render(<OpenApiSettings />));
  expect(document.querySelector<HTMLTextAreaElement>('[aria-label="访问密钥：迁移"]')?.value).toBe(fullKey);
  await copy();
  expect(mocks.copy).toHaveBeenCalledWith(fullKey);
  expect(document.body.textContent).not.toContain('完整密钥仅在创建时显示');
});

it('hides complete values and copy controls without management permission', async () => {
  mocks.manage = false; mocks.slug = 'prod';
  mocks.config.mockResolvedValue({ workspaceSlug: 'prod', enabled: true, keys: [{ id: 2, keyName: '迁移', keyPrefix: 'rfk_test', apiKey: fullKey }] });
  await act(async () => root.render(<OpenApiSettings />));
  expect(document.querySelector('textarea')).toBeNull();
  expect(document.body.textContent).not.toContain('复制完整密钥');
  expect(document.body.textContent).toContain('仅管理人员可查看完整密钥');
});
