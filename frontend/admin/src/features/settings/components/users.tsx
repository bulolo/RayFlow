'use client';

import { useMemo, useState } from 'react';
import { Pencil, Search, Trash2, UserRound, Users as UsersIcon } from 'lucide-react';
import { toast } from 'sonner';
import {
  type TenantUserResponse,
  type UserCreateRequest,
  type UserUpdateRequest,
  useCreateUser,
  useDeleteUser,
  useListUsers,
  useUpdateUser,
} from '@/lib/sdk';
import { useUIStore } from '@/stores/ui-store';
import { Badge, Button, Field, SelectField } from '@/components/ui';
import { SectionCard, SectionHeader } from '@/features/settings/components/sections';

export function Users() {
  const selectedOrg = useUIStore((state) => state.selectedOrg);
  const users = useListUsers({ query: { staleTime: 30_000 } });
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();
  const deleteUser = useDeleteUser();
  const [formOpen, setFormOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [editing, setEditing] = useState<TenantUserResponse | null>(null);
  const [form, setForm] = useState<UserCreateRequest & { confirmPassword?: string }>({
    username: '',
    password: '',
    confirmPassword: '',
    nickname: '',
    email: '',
    role: 'USER',
    status: 1,
  });

  function openCreate() {
    setEditing(null);
    setForm({
      username: '',
      password: '',
      confirmPassword: '',
      nickname: '',
      email: '',
      role: 'USER',
      status: 1,
    });
    setFormOpen(true);
  }

  function openEdit(user: TenantUserResponse) {
    setEditing(user);
    setForm({
      username: user.username ?? '',
      password: '',
      confirmPassword: '',
      nickname: user.nickname ?? '',
      email: user.email ?? '',
      role: user.role as 'ADMIN' | 'USER',
      status: user.status ?? 1,
    });
    setFormOpen(true);
  }

  async function handleSubmit() {
    if (!editing && form.password !== form.confirmPassword) {
      toast.error('两次密码输入不一致');
      return;
    }

    if (editing) {
      if (!editing.id) return;
      const payload: UserUpdateRequest = {
        nickname: form.nickname,
        email: form.email,
        role: form.role,
        status: form.status,
        password: form.password?.trim() ? form.password : undefined,
      };
      await updateUser.mutateAsync({ id: editing.id, data: payload });
    } else {
      const payload: UserCreateRequest = {
        username: form.username,
        password: form.password,
        nickname: form.nickname,
        email: form.email,
        role: form.role,
        status: form.status,
      };
      await createUser.mutateAsync({ data: payload });
    }

    setFormOpen(false);
    setEditing(null);
    void users.refetch();
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
  }

  async function handleDelete(user: TenantUserResponse) {
    if (!user.id) return;
    if (!window.confirm(`确认将用户「${user.username}」移出当前组织？`)) return;
    await deleteUser.mutateAsync({ id: user.id });
    void users.refetch();
  }

  const rows = useMemo(() => {
    const items = users.data ?? [];
    const normalized = keyword.trim().toLowerCase();
    if (!normalized) return items;
    return items.filter((user) =>
      [user.username, user.nickname, user.email, user.role]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(normalized),
    );
  }, [keyword, users.data]);

  return (
    <div className="w-full space-y-6">
      <SectionHeader
        action={
          <Button onClick={openCreate} variant="primary" className="h-9 px-4 text-xs font-bold shadow-sm">
            新增用户
          </Button>
        }
        description={`管理当前组织「${selectedOrg}」下的控制台账号、角色分配和登录状态。`}
        title="用户管理"
      />

      {formOpen ? (
        <SectionCard title={editing ? '编辑账号' : '新增账号'}>
          <div className="grid gap-4 p-5">
            <Field
              label="用户名"
              value={form.username}
              disabled={Boolean(editing)}
              onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))}
            />
            <Field
              label="昵称"
              value={form.nickname ?? ''}
              onChange={(event) => setForm((current) => ({ ...current, nickname: event.target.value }))}
            />
            <Field
              label="邮箱"
              type="email"
              value={form.email ?? ''}
              onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
            />
            <SelectField
              label="角色"
              value={form.role}
              onValueChange={(value) => setForm((current) => ({ ...current, role: value as 'ADMIN' | 'USER' }))}
              options={[
                { label: '管理员', value: 'ADMIN' },
                { label: '成员', value: 'USER' },
              ]}
            />
            <Field
              label={editing ? '新密码' : '密码'}
              type="password"
              value={form.password}
              onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))}
              placeholder={editing ? '留空表示不修改' : ''}
            />
            {!editing ? (
              <Field
                label="确认密码"
                type="password"
                value={form.confirmPassword}
                onChange={(event) => setForm((current) => ({ ...current, confirmPassword: event.target.value }))}
              />
            ) : null}
            <SelectField
              label="状态"
              value={String(form.status)}
              onValueChange={(value) => setForm((current) => ({ ...current, status: Number(value) }))}
              options={[
                { label: '启用', value: '1' },
                { label: '停用', value: '0' },
              ]}
            />
          </div>
          <div className="flex justify-end gap-2 px-5 py-4">
            <Button onClick={closeForm} className="h-9 px-4 text-xs font-bold">
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSubmit()}
              disabled={createUser.isPending || updateUser.isPending}
              className="h-9 px-4 text-xs font-bold shadow-sm"
            >
              {editing ? '保存' : '创建'}
            </Button>
          </div>
        </SectionCard>
      ) : null}

      <div className="rounded-lg border border-border-subtle bg-white p-3 shadow-card">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            placeholder="搜索姓名、用户名或邮箱..."
            className="h-9 w-full rounded-lg border border-border-subtle bg-zinc-50 pl-9 pr-3 text-xs outline-none transition-colors focus:border-primary/50 focus:ring-1 focus:ring-primary/20"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
        </div>
      </div>

      <div className="space-y-3">
        {rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-muted/30 py-16 text-center">
            <div className="rounded-full bg-primary/10 p-3">
              <UsersIcon className="h-6 w-6 text-primary" />
            </div>
            <p className="text-sm font-medium text-foreground">暂无用户</p>
            <p className="text-xs text-muted-foreground">添加当前组织的第一个控制台用户</p>
          </div>
        ) : (
          rows.map((user) => (
            <div
              key={user.id}
              className="group flex items-center justify-between rounded-xl border border-border-subtle bg-white px-5 py-4 shadow-card"
            >
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-zinc-100 text-muted-foreground transition-colors group-hover:bg-white group-hover:text-primary">
                  <UserRound className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-foreground">{user.nickname || user.username}</span>
                    <Badge
                      className={
                        user.role === 'ADMIN'
                          ? 'h-4 text-[10px] font-black'
                          : 'h-4 border border-zinc-200 bg-zinc-100 px-1.5 text-[10px] font-black text-muted-foreground'
                      }
                      tone={user.role === 'ADMIN' ? 'info' : 'neutral'}
                    >
                      {user.role === 'ADMIN' ? '管理员' : '成员'}
                    </Badge>
                    <Badge tone={user.status === 1 ? 'success' : 'neutral'}>
                      {user.status === 1 ? '启用' : '停用'}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                    {[
                      user.username ? (user.username.includes('@') ? user.username : `@${user.username}`) : null,
                      user.email && user.email !== user.username ? user.email : null,
                      user.lastLoginAt ? `最后登录 ${user.lastLoginAt.replace('T', ' ').slice(0, 16)}` : '未登录',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  onClick={() => openEdit(user)}
                  variant="ghost"
                  className="h-8 w-8 p-0 text-muted-foreground opacity-0 transition-all hover:bg-primary/10 hover:text-primary group-hover:opacity-100"
                  title="编辑用户"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  onClick={() => void handleDelete(user)}
                  variant="ghost"
                  className="h-8 w-8 p-0 text-muted-foreground opacity-0 transition-all hover:bg-rose-50 hover:text-rose-700 group-hover:opacity-100"
                  title="移除用户"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
