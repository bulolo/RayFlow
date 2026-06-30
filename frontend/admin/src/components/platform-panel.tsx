'use client';

import { useEffect, useMemo, useState } from 'react';
import { Building2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  type TenantRequest,
  type TenantResponse,
  useCreatePlatformTenant,
  useDeletePlatformTenant,
  useListPlatformTenants,
  useUpdatePlatformTenant,
} from '@/lib/sdk';
import { getToken } from '@/lib/auth';
import { useUIStore } from '@/lib/store';
import { Badge, Button, Card, Field, Modal, Textarea } from '@/components/ui';
import { SettingsCard, SettingsSectionHeader } from '@/components/settings-sections';

const emptyForm: TenantRequest = {
  tenantName: '',
  tenantSlug: '',
  status: 'ACTIVE',
  description: '',
};

const statusLabel: Record<string, string> = {
  ACTIVE: '启用',
  INACTIVE: '停用',
};

export function PlatformPanel() {
  const [hasToken, setHasToken] = useState(false);
  const user = useUIStore((state) => state.user);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TenantResponse | null>(null);
  const [form, setForm] = useState<TenantRequest>(emptyForm);
  const [keyword, setKeyword] = useState('');

  useEffect(() => {
    setHasToken(Boolean(getToken()));
  }, []);

  const tenants = useListPlatformTenants({ query: { enabled: hasToken && user?.role === 'ADMIN' } });
  const createTenant = useCreatePlatformTenant();
  const updateTenant = useUpdatePlatformTenant();
  const deleteTenant = useDeletePlatformTenant();

  async function handleSubmit() {
    if (editing) {
      if (!editing.id) return;
      await updateTenant.mutateAsync({ id: editing.id, data: form });
    } else {
      await createTenant.mutateAsync({ data: form });
    }
    setModalOpen(false);
    setEditing(null);
    setForm(emptyForm);
    void tenants.refetch();
  }

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setModalOpen(true);
  }

  function openEdit(tenant: TenantResponse) {
    setEditing(tenant);
    setForm({
      tenantName: tenant.tenantName ?? '',
      tenantSlug: tenant.tenantSlug ?? '',
      status: tenant.status ?? 'ACTIVE',
      description: tenant.description ?? '',
    });
    setModalOpen(true);
  }

  async function handleDelete(tenant: TenantResponse) {
    if (!tenant.id) return;
    if (!window.confirm(`确认删除组织「${tenant.tenantName}」？`)) return;
    await deleteTenant.mutateAsync({ id: tenant.id });
    void tenants.refetch();
  }

  const filteredTenants = useMemo(() => {
    const rows = tenants.data ?? [];
    const normalized = keyword.trim().toLowerCase();
    if (!normalized) return rows;
    return rows.filter((tenant) => {
      const text = [
        tenant.tenantName,
        tenant.tenantSlug,
        tenant.description,
        tenant.status,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return text.includes(normalized);
    });
  }, [keyword, tenants.data]);

  if (user?.role !== 'ADMIN') {
    return (
      <Card className="p-6">
        <div className="text-sm font-semibold text-slate-800">仅超级管理员可管理组织开通。</div>
        <div className="mt-2 text-sm text-slate-500">当前账号没有平台管理权限。</div>
      </Card>
    );
  }

  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader
        title="组织管理"
        description="在平台侧统一开通组织，维护租户标识、状态和说明信息。"
        action={
          <Button variant="primary" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            创建组织
          </Button>
        }
      />

      <SettingsCard title="组织列表">
        <div className="flex items-center justify-between border-b border-border-subtle bg-zinc-50/30 p-4">
          <label className="relative w-72 max-w-full">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              placeholder="搜索组织名称或标识..."
              className="h-9 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-xs outline-none transition-colors focus:border-primary/50 focus:ring-1 focus:ring-primary/20"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
          </label>
        </div>
        <div className="divide-y divide-zinc-100">
          {filteredTenants.length ? (
            filteredTenants.map((tenant) => (
              <div key={tenant.id} className="group p-4 transition-colors hover:bg-zinc-50/50">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex flex-1 items-center gap-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-zinc-100 transition-colors group-hover:bg-white">
                      <Building2 className="h-5 w-5 text-muted-foreground group-hover:text-primary" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-sm font-bold text-foreground">{tenant.tenantName}</h3>
                        <Badge className="h-4 border border-zinc-200 bg-zinc-100 px-1.5 text-[10px] font-black uppercase tracking-tight text-muted-foreground">
                          {tenant.tenantSlug}
                        </Badge>
                        <Badge
                          className={
                            tenant.status === 'ACTIVE'
                              ? 'h-4 border-emerald-100 bg-emerald-50 text-[10px] font-black text-emerald-600'
                              : 'h-4 border-red-100 bg-red-50 text-[10px] font-black text-red-500'
                          }
                        >
                          {tenant.status ? (statusLabel[tenant.status] ?? tenant.status) : '未知'}
                        </Badge>
                      </div>
                      <div className="mt-0.5 text-xs font-medium text-muted-foreground">
                        {tenant.description || '暂无说明'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      className="h-8 w-8 p-0 text-muted-foreground opacity-0 transition-all hover:bg-primary/10 hover:text-primary group-hover:opacity-100"
                      onClick={() => openEdit(tenant)}
                      title="编辑组织"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      className="h-8 w-8 p-0 text-muted-foreground opacity-0 transition-all hover:bg-red-50 hover:text-red-500 group-hover:opacity-100"
                      onClick={() => void handleDelete(tenant)}
                      title="删除组织"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            ))
          ) : (
            <div className="p-12 text-center text-sm text-muted-foreground">暂无组织</div>
          )}
        </div>
      </SettingsCard>

      <Modal
        open={modalOpen}
        onOpenChange={setModalOpen}
        title={editing ? '编辑组织' : '创建组织'}
        submitLabel={editing ? '保存' : '创建'}
        onSubmit={() => void handleSubmit()}
        disabled={createTenant.isPending || updateTenant.isPending}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="组织名称" value={form.tenantName} onChange={(event) => setForm((current) => ({ ...current, tenantName: event.target.value }))} />
          <Field label="组织标识" value={form.tenantSlug} onChange={(event) => setForm((current) => ({ ...current, tenantSlug: event.target.value.toLowerCase() }))} />
          <label>
            <span className="mb-1.5 block text-xs font-semibold text-slate-500">状态</span>
            <select
              className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              value={form.status}
              onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as TenantRequest['status'] }))}
            >
              <option value="ACTIVE">启用</option>
              <option value="INACTIVE">停用</option>
            </select>
          </label>
          <div className="md:col-span-2">
            <Textarea
              label="说明"
              rows={4}
              value={form.description ?? ''}
              onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
