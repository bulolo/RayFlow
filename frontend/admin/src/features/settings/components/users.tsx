'use client';

import { useState } from 'react';
import { KeyRound, Pencil, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import {
  type TenantUserResponse,
  type UserCreateRequest,
  type UserPasswordResetRequest,
  type UserUpdateRequest,
  useCreateUser,
  useDeleteUser,
  useListUsers,
  useResetUserPassword,
  useUpdateUser,
} from '@/shared/api';
import { isPlatformSuperAdmin } from '@/shared/auth/roles';
import { useAuthStore } from '@/stores/auth-store';
import { useTenantStore } from '@/stores/tenant-store';
import { Badge, Button, ConfirmModal, Field, Modal, SelectField, SectionHeader } from '@/components/ui';
import { TableEmpty, TablePagination, TableShell, TableToolbar } from '@/components/data-display/table-shell';
import { getErrorMessage } from '@/lib/error-message';
import { MemberRolePreview } from './member-role-preview';
import { hasWorkspacePermission, useWorkspacePermissions } from '@/shared/auth/workspace-permissions';

type MemberMode = 'existing' | 'new';
type TenantUserWithRoles = TenantUserResponse & {
  workspaceRoles?: { id: number; name: string; systemKey?: string | null }[];
};

export function Users() {
  const selectedOrg = useTenantStore((state) => state.selectedOrg);
  const permissions = useWorkspacePermissions();
  const user = useAuthStore((state) => state.user);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [keyword, setKeyword] = useState('');
  const users = useListUsers(
    { isPager: 1, keyword: keyword.trim() || undefined, page, size: pageSize },
    { query: { staleTime: 30_000 } },
  );
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();
  const deleteUser = useDeleteUser();
  const resetUserPassword = useResetUserPassword();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TenantUserWithRoles | null>(null);
  const [pendingDeleteUser, setPendingDeleteUser] = useState<TenantUserWithRoles | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<TenantUserWithRoles | null>(null);
  const [memberMode, setMemberMode] = useState<MemberMode>('existing');
  const [form, setForm] = useState<UserCreateRequest & { confirmPassword?: string }>({
    username: '',
    password: '',
    confirmPassword: '',
    nickname: '',
    email: '',
    status: 1,
  });
  const [passwordForm, setPasswordForm] = useState<UserPasswordResetRequest & { confirmPassword: string }>({
    password: '',
    confirmPassword: '',
  });
  const canAttachExistingUser = isPlatformSuperAdmin(user);
  const canCreateMember = hasWorkspacePermission(permissions.data, 'member:create');
  const canEditMember = hasWorkspacePermission(permissions.data, 'member:update');
  const canResetPassword = hasWorkspacePermission(permissions.data, 'member:password');
  const canDeleteMember = hasWorkspacePermission(permissions.data, 'member:delete');
  const canAssignRoles = hasWorkspacePermission(permissions.data, 'permission:assign') && canEditMember;

  function openCreate() {
    setEditing(null);
    setMemberMode(canAttachExistingUser ? 'existing' : 'new');
    setForm({
      username: '',
      password: '',
      confirmPassword: '',
      nickname: '',
      email: '',
      status: 1,
    });
    setFormOpen(true);
  }

  function openEdit(user: TenantUserWithRoles) {
    setEditing(user);
    setMemberMode('existing');
    setForm({
      username: user.username ?? '',
      password: '',
      confirmPassword: '',
      nickname: user.nickname ?? '',
      email: user.email ?? '',
      status: user.status ?? 1,
    });
    setFormOpen(true);
  }

  async function handleSubmit() {
    if (!canSubmit) {
      return;
    }

    if (!editing && memberMode === 'new' && form.password !== form.confirmPassword) {
      toast.error('两次密码输入不一致');
      return;
    }

    try {
      if (editing) {
        if (!editing.id) return;
        const payload: UserUpdateRequest = {
          nickname: form.nickname,
          email: form.email,
          status: form.status,
        };
        await updateUser.mutateAsync({ id: editing.id, data: payload });
      } else {
        const payload: UserCreateRequest = memberMode === 'existing'
          ? {
              username: form.username.trim(),
            }
          : {
              username: form.username.trim(),
              password: form.password,
              nickname: form.nickname,
              email: form.email,
              status: form.status,
            };
        await createUser.mutateAsync({ data: payload });
      }

      setFormOpen(false);
      setEditing(null);
      void users.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, editing ? '更新成员失败' : '添加成员失败'));
    }
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    setMemberMode(canAttachExistingUser ? 'existing' : 'new');
  }

  async function handleDelete(user: TenantUserWithRoles) {
    if (!user.id) return;
    try {
      await deleteUser.mutateAsync({ id: user.id });
      setPendingDeleteUser(null);
      void users.refetch();
    } catch (error) {
      toast.error(getErrorMessage(error, '移除成员失败'));
    }
  }

  function openPasswordReset(user: TenantUserWithRoles) {
    setPasswordTarget(user);
    setPasswordForm({ password: '', confirmPassword: '' });
  }

  async function handlePasswordReset() {
    if (!passwordTarget?.id || passwordResetDisabled) {
      return;
    }
    try {
      await resetUserPassword.mutateAsync({ id: passwordTarget.id, data: { password: passwordForm.password } });
      toast.success(`成员「${passwordTarget.username ?? passwordTarget.nickname ?? passwordTarget.id}」密码已重置`);
      setPasswordTarget(null);
      setPasswordForm({ password: '', confirmPassword: '' });
    } catch (error) {
      toast.error(getErrorMessage(error, '重置密码失败'));
    }
  }

  const rows = (users.data?.list ?? []) as TenantUserWithRoles[];
  const total = users.data?.pagination?.total ?? rows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const usernameError = !form.username.trim() ? '账号不能为空' : '';
  const passwordError = !editing && memberMode === 'new'
    ? !form.password?.trim()
      ? '新账号密码不能为空'
      : form.password.length < 8
        ? '新账号密码至少 8 位'
        : ''
    : '';
  const confirmPasswordError = !editing && memberMode === 'new' && form.password !== form.confirmPassword ? '两次密码输入不一致' : '';
  const resetPasswordError = !passwordForm.password.trim()
    ? '新密码不能为空'
    : passwordForm.password.length < 8
      ? '新密码至少 8 位'
      : '';
  const resetConfirmPasswordError = passwordForm.password !== passwordForm.confirmPassword ? '两次密码输入不一致' : '';
  const emailError = form.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) ? '请输入合法的邮箱地址' : '';
  const canSubmit = editing
    ? !emailError
    : !usernameError && !emailError && (memberMode === 'existing' || (!passwordError && !confirmPasswordError));
  const passwordResetDisabled = Boolean(resetPasswordError || resetConfirmPasswordError);
  const addMemberDescription = canAttachExistingUser
    ? '可选择已有账号加入当前工作空间，或创建新账号后加入。'
    : '可创建新账号并加入当前工作空间；需要从其他工作空间添加已有账号时，请联系平台管理员。';

  return (
    <div className="w-full space-y-6">
        <SectionHeader
        action={canCreateMember ? <Button onClick={openCreate} variant="primary" className="h-9 px-4 text-xs font-bold shadow-sm">
          添加成员
        </Button> : undefined}
        description={`管理当前工作空间「${selectedOrg}」的成员和角色分配。跨工作空间添加已有账号需由平台管理员处理。`}
        title="成员管理"
      />

      <Modal
        open={formOpen}
        onOpenChange={(open) => {
          if (!open) closeForm();
        }}
        title={editing ? '编辑成员' : '添加成员'}
        description={editing ? '编辑成员资料；角色分配可在成员列表的角色栏调整。跨工作空间共享账号的资料、状态和密码需由平台管理员修改。' : addMemberDescription}
        submitLabel={editing ? '保存' : '添加'}
        closeDisabled={createUser.isPending || updateUser.isPending}
        submitDisabled={createUser.isPending || updateUser.isPending || !canSubmit}
        onSubmit={() => void handleSubmit()}
        size="lg"
      >
          <div className="grid gap-5">
            {!editing && canAttachExistingUser ? (
              <div>
                <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">添加方式</span>
                <div className="grid grid-cols-2 rounded-lg border border-border bg-zinc-50 p-1">
                  {[
                    { label: '选择已有账号', value: 'existing' },
                    { label: '创建新账号', value: 'new' },
                  ].map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => {
                        setMemberMode(option.value as MemberMode);
                        setForm((current) => ({
                          ...current,
                          password: '',
                          confirmPassword: '',
                          nickname: option.value === 'existing' ? '' : current.nickname,
                          email: option.value === 'existing' ? '' : current.email,
                          status: 1,
                        }));
                      }}
                      className={`h-8 rounded-md text-xs font-bold transition ${
                        memberMode === option.value
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            <Field
              label="账号"
              placeholder={editing ? '' : memberMode === 'existing' ? '请输入账号' : '请输入新账号'}
              hint={!editing && memberMode === 'existing' ? '请填写登录时使用的账号，不支持昵称。' : undefined}
              value={form.username}
              disabled={Boolean(editing)}
              error={!editing ? usernameError : ''}
              required
              autoComplete="off"
              onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))}
            />
            {editing || memberMode === 'new' ? (
              <>
                <Field
                  label="昵称"
                  value={form.nickname ?? ''}
                  onChange={(event) => setForm((current) => ({ ...current, nickname: event.target.value }))}
                />
                <Field
                  label="联系邮箱"
                  type="email"
                  value={form.email ?? ''}
                  error={emailError}
                  autoComplete="off"
                  onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
                />
              </>
            ) : (
              <div className="rounded-lg border border-dashed border-border-subtle bg-zinc-50/70 px-4 py-3">
                <div className="text-xs font-bold text-slate-700">加入已有账号</div>
                <p className="mt-1 text-[11px] leading-5 text-slate-500">
                  工作空间管理员不能直接添加其他工作空间的账号。需要跨工作空间加入已有账号时，请联系平台管理员处理。
                </p>
              </div>
            )}
            {memberMode === 'new' ? (
              <>
                <Field
                  label="密码"
                  type="password"
                  value={form.password}
                  onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))}
                  error={passwordError}
                  required
                  autoComplete="new-password"
                  placeholder="新账号至少 8 位"
                />
              </>
            ) : null}
            {!editing && memberMode === 'new' ? (
              <>
                <Field
                  label="确认密码"
                  type="password"
                  value={form.confirmPassword}
                  error={confirmPasswordError}
                  required
                  autoComplete="new-password"
                  onChange={(event) => setForm((current) => ({ ...current, confirmPassword: event.target.value }))}
                />
              </>
            ) : null}
            {editing || memberMode === 'new' ? (
              <SelectField
                label="状态"
                value={String(form.status)}
                required
                onValueChange={(value) => setForm((current) => ({ ...current, status: Number(value) }))}
                options={[
                  { label: '启用', value: '1' },
                  { label: '停用', value: '0' },
                ]}
              />
            ) : null}
          </div>
      </Modal>

      <TableToolbar
        onSearchChange={(value) => {
          setKeyword(value);
          setPage(1);
        }}
        searchPlaceholder="搜索账号、昵称、联系邮箱或角色"
        searchValue={keyword}
      />

      <TableShell>
        <table className="w-full border-collapse text-left text-sm">
          <thead className="border-b border-border-subtle bg-slate-50/70 text-xs font-semibold text-slate-500">
            <tr>
              <th className="px-5 py-3 font-semibold">用户</th>
              <th className="px-5 py-3 font-semibold">联系邮箱</th>
              <th className="px-5 py-3 font-semibold">角色</th>
              <th className="px-5 py-3 font-semibold">状态</th>
              <th className="px-5 py-3 font-semibold">最后登录</th>
              <th className="px-5 py-3 text-right font-semibold">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle bg-white">
            {rows.length ? (
              rows.map((user) => (
                <tr key={user.id} className="transition-colors hover:bg-slate-50/50">
                  <td className="px-5 py-3">
                    <div className="font-bold text-slate-900">{user.nickname || user.username || '-'}</div>
                    <div className="mt-0.5 text-xs font-medium text-slate-400">
                      {user.username ? (user.username.includes('@') ? user.username : `@${user.username}`) : '-'}
                    </div>
                  </td>
                  <td className="px-5 py-3 text-xs font-semibold text-slate-500">{user.email || '-'}</td>
                  <td className="px-5 py-3">{canAssignRoles && user.id
                    ? <MemberRolePreview userId={user.id} username={user.username ?? user.nickname ?? String(user.id)} workspaceRoles={user.workspaceRoles} />
                    : <div className="max-w-60 text-xs text-slate-600">{user.workspaceRoles?.map((role) => role.name).join('、') || '未分配'}</div>}</td>
                  <td className="px-5 py-3">
                    <Badge tone={user.status === 1 ? 'success' : 'neutral'}>{user.status === 1 ? '启用' : '停用'}</Badge>
                  </td>
                  <td className="px-5 py-3 text-xs font-semibold text-slate-500">
                    {user.lastLoginAt ? user.lastLoginAt.replace('T', ' ').slice(0, 16) : '未登录'}
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex justify-end gap-1.5">
                      {canEditMember && <Button onClick={() => openEdit(user)} variant="ghost" className="h-7 w-7 p-0" title="编辑成员" aria-label="编辑成员">
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>}
                      {canResetPassword && <Button
                        onClick={() => openPasswordReset(user)}
                        variant="ghost"
                        className="h-7 w-7 p-0"
                        title="重置密码"
                        aria-label="重置密码"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                      </Button>}
                      {canDeleteMember && <Button
                        onClick={() => setPendingDeleteUser(user)}
                        variant="ghost"
                        className="h-7 w-7 p-0 text-rose-600 hover:text-rose-700"
                        title="移除成员"
                        aria-label="移除成员"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>}
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <TableEmpty colSpan={6} message="暂无成员" />
            )}
          </tbody>
        </table>
        <TablePagination
          disabled={users.isLoading || users.isFetching}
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
      <Modal
        open={Boolean(passwordTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setPasswordTarget(null);
            setPasswordForm({ password: '', confirmPassword: '' });
          }
        }}
        title="重置成员密码"
        description={`为成员「${passwordTarget?.username ?? ''}」设置全局账号密码；共享账号需由平台管理员处理。`}
        submitLabel="重置密码"
        closeDisabled={resetUserPassword.isPending}
        submitDisabled={resetUserPassword.isPending || passwordResetDisabled}
        onSubmit={() => void handlePasswordReset()}
        size="compact"
      >
        <div className="grid gap-4">
          <Field
            label="新密码"
            type="password"
            value={passwordForm.password}
            error={resetPasswordError}
            required
            autoComplete="new-password"
            placeholder="至少 8 位"
            onChange={(event) => setPasswordForm((current) => ({ ...current, password: event.target.value }))}
          />
          <Field
            label="确认密码"
            type="password"
            value={passwordForm.confirmPassword}
            error={resetConfirmPasswordError}
            required
            autoComplete="new-password"
            onChange={(event) => setPasswordForm((current) => ({ ...current, confirmPassword: event.target.value }))}
          />
        </div>
      </Modal>
      <ConfirmModal
        description={`移除后，成员「${pendingDeleteUser?.username ?? ''}」将失去当前工作空间的控制台访问权限。`}
        onConfirm={() => void (pendingDeleteUser ? handleDelete(pendingDeleteUser) : Promise.resolve())}
        onClose={() => setPendingDeleteUser(null)}
        open={Boolean(pendingDeleteUser)}
        title="移除工作空间成员"
        tone="danger"
      />
    </div>
  );
}
