'use client';

import { Tooltip } from '@/components/ui';
import { useState } from 'react';
import { ArrowLeft, CircleAlert, Lock, LockKeyhole, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import {
  type TenantRequest,
  type TenantResponse,
  useCreatePlatformTenant,
  useDeletePlatformTenant,
  useListPlatformTenants,
  useUpdatePlatformTenant,
  useGetPlatformSystemInfo,
} from '@/shared/api';
import { isPlatformSuperAdmin } from '@/shared/auth/roles';
import { useAuthStore } from '@/stores/auth-store';
import { Badge, Button, Card as UiCard, ConfirmModal, Field, SelectField, Textarea, SectionCard, SectionHeader } from '@/components/ui';
import { TableEmpty, TablePagination, TableShell, TableToolbar } from '@/components/data-display/table-shell';
import { toast } from 'sonner';
import { getErrorMessage } from '@/lib/error-message';

type TenantForm = Omit<Required<TenantRequest>, 'status' | 'description' | 'locked'> & {
  status: 'ACTIVE' | 'INACTIVE';
  locked: boolean;
  description: string;
};

type AdminMode = 'existing' | 'new';

const emptyForm: TenantForm = {
  tenantName: '',
  tenantSlug: '',
  status: 'ACTIVE',
  locked: false,
  description: '',
  adminUsername: '',
  adminPassword: '',
  adminNickname: '',
  adminEmail: '',
};

const statusLabel: Record<string, string> = {
  ACTIVE: '启用',
  INACTIVE: '停用',
};

const tenantSlugPattern = /^[a-z0-9][a-z0-9-]{1,62}$/;

export function Tenants() {
  const authenticated = useAuthStore((state) => state.authenticated);
  const user = useAuthStore((state) => state.user);
  const systemInfo = useGetPlatformSystemInfo({ query: { staleTime: 30_000 } });
  const tenantFeatureEnabled = systemInfo.data?.system?.licenseFeatures?.includes('multi_tenant_admin');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [keyword, setKeyword] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TenantResponse | null>(null);
  const [pendingDeleteTenant, setPendingDeleteTenant] = useState<TenantResponse | null>(null);
  const [adminMode, setAdminMode] = useState<AdminMode>('existing');
  const [form, setForm] = useState<TenantForm>(emptyForm);

  const tenants = useListPlatformTenants(
    { isPager: 1, keyword: keyword.trim() || undefined, page, size: pageSize },
    { query: { enabled: authenticated && isPlatformSuperAdmin(user) } },
  );
  const createTenant = useCreatePlatformTenant();
  const updateTenant = useUpdatePlatformTenant();
  const deleteTenant = useDeletePlatformTenant();

  async function handleSubmit() {
    if (!canSubmit) {
      return;
    }
    try {
      if (editing) {
        if (!editing.id) return;
        await updateTenant.mutateAsync({
          id: editing.id,
          data: {
            tenantName: form.tenantName,
            tenantSlug: form.tenantSlug,
            status: form.status,
            locked: form.locked,
            description: form.description,
          },
        });
      } else {
        await createTenant.mutateAsync({
          data: form,
        });
      }
      setFormOpen(false);
      setEditing(null);
      setForm(emptyForm);
      void tenants.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, editing ? '更新工作空间失败' : '开通工作空间失败'));
    }
  }

  function openCreate() {
    setEditing(null);
    setAdminMode('existing');
    setForm(emptyForm);
    setFormOpen(true);
  }

  function openEdit(tenant: TenantResponse) {
    setEditing(tenant);
    setAdminMode('existing');
    setForm({
      tenantName: tenant.tenantName ?? '',
      tenantSlug: tenant.tenantSlug ?? '',
      status: tenant.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      locked: Boolean(tenant.locked),
      description: tenant.description ?? '',
      adminUsername: '',
      adminPassword: '',
      adminNickname: '',
      adminEmail: '',
    });
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    setAdminMode('existing');
    setForm(emptyForm);
  }

  async function handleDelete(tenant: TenantResponse) {
    if (!tenant.id || tenant.systemBuiltIn || tenant.locked) return;
    try {
      await deleteTenant.mutateAsync({ id: tenant.id });
      setPendingDeleteTenant(null);
      void tenants.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '删除工作空间失败'));
    }
  }

  const rows = tenants.data?.list ?? [];
  const total = tenants.data?.pagination?.total ?? rows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const tenantNameError = form.tenantName.trim() ? '' : '名称不能为空';
  const tenantSlugError = !form.tenantSlug.trim()
    ? '标识不能为空'
    : tenantSlugPattern.test(form.tenantSlug)
      ? ''
      : '标识仅支持小写字母、数字和中划线，且长度需在 2-63 之间';
  const adminUsernameError = !editing && !form.adminUsername.trim() ? '初始管理员账号不能为空' : '';
  const adminPasswordError = !editing && adminMode === 'new' && form.adminPassword.length < 8 ? '新用户密码至少 8 位' : '';
  const adminEmailError =
    !editing && form.adminEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.adminEmail.trim())
      ? '请输入合法的邮箱地址'
      : '';
  const editingLockedTenant = Boolean(editing?.locked);
  const canSubmit = editing
    ? !tenantNameError && !tenantSlugError
    : !tenantNameError && !tenantSlugError && !adminUsernameError && !adminPasswordError && !adminEmailError;

  if (!isPlatformSuperAdmin(user)) {
    return (
      <UiCard className="p-6">
        <div className="text-sm font-semibold text-foreground">仅超级管理员可开通工作空间。</div>
        <div className="mt-2 text-sm text-muted-foreground">当前账号没有平台管理权限。</div>
      </UiCard>
    );
  }

  return (
    <div className="max-w-5xl space-y-6">
      {systemInfo.data && !tenantFeatureEnabled ? <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900"><LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" /><div><div className="text-sm font-bold">多租户管理需要企业版授权</div><div className="mt-1 text-xs leading-5 text-amber-800">上传有效授权后才能进行工作空间管理。</div></div></div> : null}
      <SectionHeader
        title={formOpen ? (editing ? '编辑工作空间' : '开通工作空间') : '工作空间'}
        description={formOpen ? '填写工作空间基础信息，并指定初始管理员。' : '在平台侧统一开通工作空间，并维护空间状态。'}
        action={
          formOpen ? (
            <Button onClick={closeForm} className="h-9 px-4 text-xs font-bold">
              <ArrowLeft className="h-4 w-4" />
              返回列表
            </Button>
          ) : (
            <Button variant="primary" onClick={openCreate}>
              <Plus className="h-4 w-4" />
              开通工作空间
            </Button>
          )
        }
      />

      {formOpen ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_280px]">
          <div className="space-y-6">
            <SectionCard title="工作空间信息">
              <div className="grid gap-4 p-5 md:grid-cols-2">
                <Field
                  label="名称"
                  value={form.tenantName}
                  error={tenantNameError}
                  disabled={editingLockedTenant}
                  hint={editingLockedTenant ? '锁定工作空间仅允许解锁，不能修改基础信息。' : undefined}
                  required
                  onChange={(event) => setForm((current) => ({ ...current, tenantName: event.target.value }))}
                />
                <Field
                  label="标识"
                  value={form.tenantSlug}
                  error={tenantSlugError}
                  disabled={Boolean(editing?.systemBuiltIn) || editingLockedTenant}
                  hint={editingLockedTenant ? '锁定工作空间仅允许解锁，不能修改基础信息。' : editing?.systemBuiltIn ? '系统默认标识不能修改。' : '只支持小写字母、数字和中划线，建议创建后保持稳定。'}
                  required
                  onChange={(event) => setForm((current) => ({ ...current, tenantSlug: event.target.value.toLowerCase() }))}
                />
                <SelectField
                  label="状态"
                  value={form.status}
                  disabled={editingLockedTenant}
                  hint={editingLockedTenant ? '锁定工作空间仅允许解锁，不能修改启停状态。' : undefined}
                  required
                  onValueChange={(value) => setForm((current) => ({ ...current, status: value as TenantForm['status'] }))}
                  options={[
                    { label: '启用', value: 'ACTIVE' },
                    { label: '停用', value: 'INACTIVE' },
                  ]}
                />
                <SelectField
                  label="操作锁定"
                  value={form.locked ? 'LOCKED' : 'UNLOCKED'}
                  required
                  onValueChange={(value) => setForm((current) => ({ ...current, locked: value === 'LOCKED' }))}
                  options={[
                    { label: '未锁定', value: 'UNLOCKED' },
                    { label: '锁定', value: 'LOCKED' },
                  ]}
                />
                <div className="rounded-lg border border-dashed border-border-subtle bg-zinc-50/70 px-4 py-3">
                  <div className="text-xs font-bold text-slate-700">工作空间路由标识</div>
                  <p className="mt-1 text-[11px] leading-5 text-slate-500">
                    建议使用稳定的英文短名，例如 `data-platform-test`、`data-platform-prod`。后续接口会基于该标识进行空间路由。
                  </p>
                </div>
                <div className="md:col-span-2">
                  <Textarea
                    label="说明"
                    rows={3}
                    value={form.description ?? ''}
                    disabled={editingLockedTenant}
                    hint={editingLockedTenant ? '锁定工作空间仅允许解锁，不能修改说明。' : undefined}
                    onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                  />
                </div>
              </div>
            </SectionCard>

            {!editing ? (
              <SectionCard title="初始管理员">
                <div className="grid gap-4 p-5 md:grid-cols-2">
                  <div className="md:col-span-2">
                    <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">账号方式</span>
                    <div className="grid grid-cols-2 rounded-lg border border-border bg-zinc-50 p-1">
                      {[
                        { label: '选择已有账号', value: 'existing' },
                        { label: '创建新账号', value: 'new' },
                      ].map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => {
                            setAdminMode(option.value as AdminMode);
                            setForm((current) => ({
                              ...current,
                              adminPassword: '',
                              adminNickname: option.value === 'existing' ? '' : current.adminNickname,
                              adminEmail: option.value === 'existing' ? '' : current.adminEmail,
                            }));
                          }}
                          className={`h-8 rounded-md text-xs font-bold transition ${
                            adminMode === option.value
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-500 hover:text-slate-900'
                          }`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className={adminMode === 'existing' ? 'min-w-0 md:col-span-2' : 'min-w-0'}>
                    <Field
                      label="账号"
                      placeholder={adminMode === 'existing' ? '请输入账号' : '请输入新账号'}
                      hint={adminMode === 'existing' ? '请填写登录时使用的账号，不支持昵称。' : undefined}
                      value={form.adminUsername}
                      error={adminUsernameError}
                      required
                      autoComplete="off"
                      onChange={(event) => setForm((current) => ({ ...current, adminUsername: event.target.value }))}
                    />
                  </div>
                  {adminMode === 'new' ? (
                    <>
                      <Field
                        label="管理员密码"
                        type="password"
                        placeholder="新用户至少 8 位"
                        value={form.adminPassword}
                        onChange={(event) => setForm((current) => ({ ...current, adminPassword: event.target.value }))}
                        error={adminPasswordError}
                        autoComplete="new-password"
                        required
                      />
                      <Field
                        label="管理员昵称"
                        placeholder="请输入管理员显示名称"
                        value={form.adminNickname}
                        onChange={(event) => setForm((current) => ({ ...current, adminNickname: event.target.value }))}
                      />
                      <Field
                        label="联系邮箱"
                        type="email"
                        placeholder="请输入联系邮箱"
                        value={form.adminEmail}
                        error={adminEmailError}
                        autoComplete="off"
                        onChange={(event) => setForm((current) => ({ ...current, adminEmail: event.target.value }))}
                      />
                    </>
                  ) : (
                    <div className="rounded-lg border border-dashed border-border-subtle bg-zinc-50/70 px-4 py-3 md:col-span-2">
                      <div className="text-xs font-bold text-slate-700">加入已有账号</div>
                      <p className="mt-1 text-[11px] leading-5 text-slate-500">
                        同一个用户可以加入多个工作空间，该账号将成为新工作空间管理员。
                      </p>
                    </div>
                  )}
                </div>
              </SectionCard>
            ) : null}

            <div className="flex justify-end gap-2">
              <Button onClick={closeForm} className="h-9 px-4 text-xs font-bold">
                取消
              </Button>
              <Button
                variant="primary"
                onClick={() => void handleSubmit()}
                disabled={createTenant.isPending || updateTenant.isPending || !canSubmit}
                className="h-9 px-4 text-xs font-bold shadow-sm"
              >
                {editing ? '保存' : '开通'}
              </Button>
            </div>
          </div>

          <div className="space-y-4">
            <section className="rounded-lg border border-border-subtle bg-white p-5 shadow-card">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                  <ShieldCheck className="h-4.5 w-4.5" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">管理员要求</div>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    开通工作空间时必须指定一名初始管理员。可以选择已有账号加入，也可以创建新账号并加入。
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-lg border border-primary/15 bg-primary/5 p-5">
              <div className="flex items-start gap-3">
                <CircleAlert className="mt-0.5 h-4.5 w-4.5 text-primary" />
                <div>
                  <div className="text-sm font-bold text-slate-900">录入建议</div>
                  <p className="mt-1 text-xs leading-5 text-slate-600">
                    生产工作空间建议保持启用并开启操作锁定。锁定后用户仍可查看空间内容，但不能执行人工写入或变更；已发布工作流的定时运行不受影响。
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
      ) : (
        <>
          <TableToolbar
            onSearchChange={(value) => {
              setKeyword(value);
              setPage(1);
            }}
            searchPlaceholder="搜索名称、标识或说明"
            searchValue={keyword}
          />

          <SectionCard title="工作空间列表">
            <TableShell className="rounded-none border-0 shadow-none">
              <table className="w-full border-collapse text-left text-sm">
                <thead className="border-b border-border-subtle bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="px-5 py-3 font-semibold">名称</th>
                    <th className="px-5 py-3 font-semibold">标识</th>
                    <th className="px-5 py-3 font-semibold">状态</th>
                    <th className="px-5 py-3 font-semibold">操作锁定</th>
                    <th className="px-5 py-3 font-semibold">说明</th>
                    <th className="px-5 py-3 text-right font-semibold">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle bg-white">
                  {rows.length ? (
                    rows.map((tenant) => (
                      <tr key={tenant.id} className="transition-colors hover:bg-slate-50/50">
                        <td className="px-5 py-3">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="truncate font-bold text-slate-900">{tenant.tenantName || '-'}</span>
                            {tenant.systemBuiltIn ? <Badge tone="info" className="shrink-0 text-[10px]">系统</Badge> : null}
                          </div>
                        </td>
                        <td className="px-5 py-3">
                          <Badge className="border border-border bg-zinc-100 px-1.5 text-[10px] font-bold tracking-tight text-muted-foreground">
                            {tenant.tenantSlug || '-'}
                          </Badge>
                        </td>
                        <td className="px-5 py-3">
                          <Badge tone={tenant.status === 'ACTIVE' ? 'success' : 'neutral'}>
                            {tenant.status ? (statusLabel[tenant.status] ?? tenant.status) : '未知'}
                          </Badge>
                        </td>
                        <td className="px-5 py-3">
                          <Badge tone={tenant.locked ? 'warning' : 'neutral'} className="gap-1">
                            {tenant.locked ? <Lock className="h-3 w-3" /> : null}
                            {tenant.locked ? '已锁定' : '未锁定'}
                          </Badge>
                        </td>
                        <Tooltip asChild content={tenant.description}><td className="max-w-[360px] truncate px-5 py-3 text-xs font-semibold text-slate-500">
                          {tenant.description || '暂无说明'}
                        </td></Tooltip>
                        <td className="px-5 py-3">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              className="h-7 w-7 p-0"
                              onClick={() => openEdit(tenant)}
                              title="编辑工作空间"
                              aria-label="编辑工作空间"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              className="h-7 w-7 p-0 text-rose-600 hover:text-rose-700"
                              onClick={() => setPendingDeleteTenant(tenant)}
                              disabled={tenant.systemBuiltIn || tenant.locked}
                              title={tenant.systemBuiltIn ? '系统默认工作空间不可删除' : tenant.locked ? '锁定工作空间需先解锁后删除' : '删除工作空间'}
                              aria-label="删除工作空间"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <TableEmpty colSpan={6} message="暂无工作空间" />
                  )}
                </tbody>
              </table>
              <TablePagination
                disabled={tenants.isLoading || tenants.isFetching}
                end={Math.min(page * pageSize, total)}
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  setPage(1);
                  setPageSize(size);
                }}
                page={page}
                pageCount={pageCount}
                pageSize={pageSize}
                start={(page - 1) * pageSize + 1}
                total={total}
              />
            </TableShell>
          </SectionCard>
        </>
      )}

      <ConfirmModal
        description={`删除后将停用工作空间「${pendingDeleteTenant?.tenantName ?? ''}」入口，相关资源归属需要单独清理。`}
        onClose={() => setPendingDeleteTenant(null)}
        onConfirm={() => void (pendingDeleteTenant ? handleDelete(pendingDeleteTenant) : Promise.resolve())}
        open={Boolean(pendingDeleteTenant)}
        title="删除工作空间"
        tone="danger"
      />
    </div>
  );
}
