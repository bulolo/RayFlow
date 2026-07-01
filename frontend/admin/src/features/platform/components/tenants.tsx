'use client';

import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import {
  type TenantRequest,
  type TenantResponse,
  useCreatePlatformTenant,
  useDeletePlatformTenant,
  useListPlatformTenants,
  useUpdatePlatformTenant,
} from '@/lib/sdk';
import { useUIStore } from '@/stores/ui-store';
import { Badge, Button, Card as UiCard, Field, Modal, SelectField, Textarea } from '@/components/ui';
import { TableEmpty, TablePagination, TableShell, TableToolbar } from '@/components/data-display/table-shell';
import { SectionCard, SectionHeader } from '@/features/settings/components/sections';
import { useAuthTokenState } from '@/hooks/use-auth-token-state';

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

export function Tenants() {
  const hasToken = useAuthTokenState();
  const user = useUIStore((state) => state.user);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [keyword, setKeyword] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TenantResponse | null>(null);
  const [form, setForm] = useState<TenantRequest>(emptyForm);

  const tenants = useListPlatformTenants(
    { is_pager: 1, keyword: keyword.trim() || undefined, page, size: pageSize },
    { query: { enabled: hasToken && user?.role === 'ADMIN' } },
  );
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

  const rows = tenants.data?.list ?? [];
  const total = tenants.data?.pagination?.total ?? rows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  if (user?.role !== 'ADMIN') {
    return (
      <UiCard className="p-6">
        <div className="text-sm font-semibold text-foreground">仅超级管理员可管理组织开通。</div>
        <div className="mt-2 text-sm text-muted-foreground">当前账号没有平台管理权限。</div>
      </UiCard>
    );
  }

  return (
    <div className="max-w-5xl space-y-6">
      <SectionHeader
        title="组织管理"
        description="在平台侧统一开通组织，维护租户标识、状态和说明信息。"
        action={
          <Button variant="primary" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            创建组织
          </Button>
        }
      />

      <TableToolbar
        count={total}
        onSearchChange={(value) => {
          setKeyword(value);
          setPage(1);
        }}
        searchPlaceholder="搜索组织名称、标识或说明"
        searchValue={keyword}
      />

      <SectionCard title="组织列表">
        <TableShell className="rounded-none border-0 shadow-none">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="border-b border-border-subtle bg-slate-50/70 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-5 py-3 font-semibold">组织名称</th>
                <th className="px-5 py-3 font-semibold">组织标识</th>
                <th className="px-5 py-3 font-semibold">状态</th>
                <th className="px-5 py-3 font-semibold">说明</th>
                <th className="px-5 py-3 text-right font-semibold">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle bg-white">
              {rows.length ? (
                rows.map((tenant) => (
                  <tr key={tenant.id} className="transition-colors hover:bg-slate-50/50">
                    <td className="px-5 py-3 font-bold text-slate-900">{tenant.tenantName || '-'}</td>
                    <td className="px-5 py-3">
                      <Badge className="border border-border bg-zinc-100 px-1.5 text-[10px] font-bold uppercase tracking-tight text-muted-foreground">
                        {tenant.tenantSlug || '-'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={tenant.status === 'ACTIVE' ? 'success' : 'neutral'}>
                        {tenant.status ? (statusLabel[tenant.status] ?? tenant.status) : '未知'}
                      </Badge>
                    </td>
                    <td className="max-w-[360px] truncate px-5 py-3 text-xs font-semibold text-slate-500" title={tenant.description}>
                      {tenant.description || '暂无说明'}
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          className="h-7 w-7 p-0"
                          onClick={() => openEdit(tenant)}
                          title="编辑组织"
                          aria-label="编辑组织"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          className="h-7 w-7 p-0 text-rose-600 hover:text-rose-700"
                          onClick={() => void handleDelete(tenant)}
                          title="删除组织"
                          aria-label="删除组织"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <TableEmpty colSpan={5} message="暂无组织" />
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
          <SelectField
            label="状态"
            value={form.status}
            onValueChange={(value) => setForm((current) => ({ ...current, status: value as TenantRequest['status'] }))}
            options={[
              { label: '启用', value: 'ACTIVE' },
              { label: '停用', value: 'INACTIVE' },
            ]}
          />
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
