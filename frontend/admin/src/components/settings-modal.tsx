'use client';

import { useMemo, useState, useEffect, type FormEvent } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Bell,
  Database,
  FolderTree,
  Info,
  LayoutDashboard,
  Lock,
  Network,
  RotateCcw,
  Settings,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Server,
  Search,
  Users,
  UserRound,
  Activity,
  Pencil,
  Trash2,
} from 'lucide-react';
import {
  type FlinkCluster,
  type FlinkClusterRequest,
  type TenantUserResponse,
  type UserCreateRequest,
  type UserUpdateRequest,
  useCreateUser,
  useCreateFlinkCluster,
  useDeleteUser,
  useDeleteFlinkCluster,
  useCheckFlinkCluster,
  useListFlinkClusters,
  useListUsers,
  useUpdateFlinkCluster,
  useUpdateUser,
} from '@/lib/sdk';
import { toast } from 'sonner';
import { useUIStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { Badge, Button, Field, Toggle } from '@/components/ui';
import { DataTable } from '@/components/data-table';
import { SettingsShellModal, type SettingsShellTab } from '@/components/settings-shell-modal';
import { SettingsCard, SettingsRow, SettingsSectionHeader } from '@/components/settings-sections';
import { AlertChannelsPanel } from '@/components/alert-channels-panel';
import { FlussPanel } from '@/components/fluss-panel';
import { PaimonPanel } from '@/components/paimon-panel';

type SettingsTabKey = 'alerts' | 'catalogs' | 'clusters' | 'users' | 'permissions' | 'global';

const settingsTabs: Array<SettingsShellTab<SettingsTabKey>> = [
  { key: 'global', label: '全局配置', description: '系统级默认参数', group: '配置', icon: SlidersHorizontal },
  { key: 'catalogs', label: '数据目录', description: 'Catalog 与湖仓入口', group: '基础资源', icon: Database },
  { key: 'clusters', label: '集群配置', description: '运行集群与连通性', group: '基础资源', icon: Server },
  { key: 'users', label: '用户管理', description: '账号、状态与登录信息', group: '访问控制', icon: Users },
  { key: 'permissions', label: '权限管理', description: '角色与操作权限', group: '访问控制', icon: ShieldCheck },
  { key: 'alerts', label: '告警渠道', description: '通知方式与告警路由', group: '通知', icon: Bell },
];

type PermissionRole = {
  key: 'USER' | 'ADMIN';
  label: string;
  hint: string;
  locked?: boolean;
};

type PermissionCap = {
  key: string;
  label: string;
  desc?: string;
  baseline?: boolean;
  defaults: Array<PermissionRole['key']>;
};

type PermissionGroup = {
  label: string;
  section: string;
  icon: React.ComponentType<{ className?: string }>;
  caps: PermissionCap[];
};

const PERMISSION_ROLES: PermissionRole[] = [
  { key: 'USER', label: '普通用户', hint: '默认查看与日常操作' },
  { key: 'ADMIN', label: '管理员', hint: '组织级配置与治理', locked: true },
];

const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    label: '总览',
    section: '控制台',
    icon: LayoutDashboard,
    caps: [
      { key: 'overview:read', label: '查看总览', baseline: true, defaults: ['USER', 'ADMIN'] },
    ],
  },
  {
    label: 'Flink 作业',
    section: '控制台',
    icon: Activity,
    caps: [
      { key: 'job:read', label: '查看作业', baseline: true, defaults: ['USER', 'ADMIN'] },
      { key: 'job:create', label: '创建作业', defaults: ['ADMIN'] },
      { key: 'job:update', label: '编辑作业', defaults: ['ADMIN'] },
      { key: 'job:operate', label: '启停作业', desc: '启动、停止、保存点与重启', defaults: ['ADMIN'] },
      { key: 'job:delete', label: '删除作业', defaults: ['ADMIN'] },
    ],
  },
  {
    label: '数据目录',
    section: '数据资源',
    icon: Database,
    caps: [
      { key: 'catalog:read', label: '查看目录', baseline: true, defaults: ['USER', 'ADMIN'] },
      { key: 'catalog:create', label: '添加目录', defaults: ['ADMIN'] },
      { key: 'catalog:update', label: '编辑目录', defaults: ['ADMIN'] },
      { key: 'catalog:delete', label: '删除目录', defaults: ['ADMIN'] },
      { key: 'catalog:test', label: '测试连通性', desc: '校验 Catalog 与底层存储配置', defaults: ['ADMIN'] },
    ],
  },
  {
    label: 'Paimon 目录',
    section: '数据资源',
    icon: FolderTree,
    caps: [
      { key: 'paimon:read', label: '查看实例', baseline: true, defaults: ['USER', 'ADMIN'] },
      { key: 'paimon:create', label: '添加实例', defaults: ['ADMIN'] },
      { key: 'paimon:update', label: '编辑实例', defaults: ['ADMIN'] },
      { key: 'paimon:delete', label: '删除实例', defaults: ['ADMIN'] },
    ],
  },
  {
    label: '集群配置',
    section: '系统设置',
    icon: Server,
    caps: [
      { key: 'cluster:read', label: '查看集群', baseline: true, defaults: ['USER', 'ADMIN'] },
      { key: 'cluster:create', label: '添加集群', defaults: ['ADMIN'] },
      { key: 'cluster:update', label: '编辑集群', defaults: ['ADMIN'] },
      { key: 'cluster:test', label: '测试连通性', defaults: ['ADMIN'] },
      { key: 'cluster:delete', label: '删除集群', defaults: ['ADMIN'] },
    ],
  },
  {
    label: '用户管理',
    section: '系统设置',
    icon: Users,
    caps: [
      { key: 'user:read', label: '查看用户', baseline: true, defaults: ['USER', 'ADMIN'] },
      { key: 'user:create', label: '创建用户', defaults: ['ADMIN'] },
      { key: 'user:update', label: '编辑用户', defaults: ['ADMIN'] },
      { key: 'user:delete', label: '移除用户', defaults: ['ADMIN'] },
    ],
  },
  {
    label: '告警渠道',
    section: '系统设置',
    icon: Bell,
    caps: [
      { key: 'channel:read', label: '查看渠道', baseline: true, defaults: ['USER', 'ADMIN'] },
      { key: 'channel:create', label: '创建渠道', defaults: ['ADMIN'] },
      { key: 'channel:update', label: '编辑渠道', defaults: ['ADMIN'] },
      { key: 'channel:test', label: '测试渠道', defaults: ['ADMIN'] },
      { key: 'channel:delete', label: '删除渠道', defaults: ['ADMIN'] },
    ],
  },
  {
    label: '权限管理',
    section: '系统设置',
    icon: ShieldCheck,
    caps: [
      { key: 'permission:read', label: '查看矩阵', baseline: true, defaults: ['USER', 'ADMIN'] },
      { key: 'permission:manage', label: '调整权限', desc: '维护角色与功能操作矩阵', defaults: ['ADMIN'] },
    ],
  },
  {
    label: '全局配置',
    section: '系统设置',
    icon: Settings2,
    caps: [
      { key: 'global:read', label: '查看配置', baseline: true, defaults: ['USER', 'ADMIN'] },
      { key: 'global:update', label: '修改默认值', defaults: ['ADMIN'] },
    ],
  },
];

function buildPermissionDefaults(groups: PermissionGroup[]) {
  const grants = new Set<string>();
  for (const group of groups) {
    for (const cap of group.caps) {
      for (const role of cap.defaults) {
        grants.add(`${cap.key}|${role}`);
      }
    }
  }
  return grants;
}

export function SettingsModal() {
  const { settingsOpen: open, setSettingsOpen: onOpenChange } = useUIStore();
  const [activeTab, setActiveTab] = useState<SettingsTabKey>('global');

  const clusters = useListFlinkClusters({ query: { enabled: open } });
  const createCluster = useCreateFlinkCluster();

  const [form, setForm] = useState<FlinkCluster>({
    clusterName: '',
    clusterType: 'standalone',
    address: 'http://host.docker.internal:8081',
    gatewayAddress: '',
    flinkVersion: '',
    description: '',
    status: 'RUNNING',
  });

  async function handleCreateCluster(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data: FlinkClusterRequest = {
      clusterName: form.clusterName?.trim() ?? '',
      clusterType: form.clusterType ?? 'standalone',
      address: form.address?.trim() ?? '',
      gatewayAddress: form.gatewayAddress?.trim() || undefined,
      flinkVersion: form.flinkVersion?.trim(),
      description: form.description?.trim(),
      status: form.status ?? 'RUNNING',
    };
    await createCluster.mutateAsync({ data });
    setForm({
      clusterName: '',
      clusterType: 'standalone',
      address: 'http://host.docker.internal:8081',
      gatewayAddress: '',
      flinkVersion: '',
      description: '',
      status: 'RUNNING',
    });
    await clusters.refetch();
  }

  if (!open) return null;

  return (
    <SettingsShellModal
      open={open}
      onOpenChange={onOpenChange}
      title="系统设置"
      headerIcon={<Settings className="h-4 w-4 text-primary" />}
      headerIconWrapperClassName="bg-primary/10"
      activeTab={activeTab}
      onActiveTabChange={setActiveTab}
      tabs={settingsTabs}
    >
      {activeTab === 'alerts' && <AlertChannelsSettings />}
      {activeTab === 'catalogs' && <CatalogSettings />}
      {activeTab === 'clusters' && (
        <ClusterSettings
          clusters={clusters.data ?? []}
          createError={createCluster.error}
          creating={createCluster.isPending}
          form={form}
          onFormChange={setForm}
          onSubmit={handleCreateCluster}
          refetchClusters={async () => {
            await clusters.refetch();
          }}
        />
      )}
      {activeTab === 'users' && <UserManagementSettings />}
      {activeTab === 'permissions' && <PermissionSettings />}
      {activeTab === 'global' && <GlobalSettings />}
    </SettingsShellModal>
  );
}

function AlertChannelsSettings() {
  return <AlertChannelsPanel />;
}

function CatalogSettings() {
  const [activeCatalogTab, setActiveCatalogTab] = useState<'paimon' | 'fluss'>('paimon');

  return (
    <div className="max-w-6xl space-y-6">
      <SettingsSectionHeader
        description="统一管理租户级 Catalog、Warehouse 与相关连通参数，属于基础资源，不放在主工作台侧边栏。"
        title="数据目录"
      />
      <div className="border-b border-border-subtle pb-3">
        <div className="inline-flex h-10 items-center justify-center rounded-lg border border-border-subtle bg-slate-100/80 p-1 text-slate-500 shadow-sm">
          <button
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-4 py-1.5 text-sm font-bold transition-colors',
              activeCatalogTab === 'paimon'
                ? 'bg-white text-primary shadow-sm'
                : 'hover:bg-white/70 hover:text-slate-950',
            )}
            onClick={() => setActiveCatalogTab('paimon')}
            type="button"
          >
            <Database className="h-4 w-4" />
            Paimon 目录
          </button>
          <button
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-4 py-1.5 text-sm font-bold transition-colors',
              activeCatalogTab === 'fluss'
                ? 'bg-white text-primary shadow-sm'
                : 'hover:bg-white/70 hover:text-slate-950',
            )}
            onClick={() => setActiveCatalogTab('fluss')}
            type="button"
          >
            <Network className="h-4 w-4" />
            Fluss 目录
          </button>
        </div>
      </div>
      <div>{activeCatalogTab === 'paimon' ? <PaimonPanel /> : <FlussPanel />}</div>
    </div>
  );
}

function ClusterSettings({
  clusters,
  createError,
  creating,
  form,
  onFormChange,
  onSubmit,
  refetchClusters,
}: {
  clusters: FlinkCluster[];
  createError: unknown;
  creating: boolean;
  form: FlinkCluster;
  onFormChange: React.Dispatch<React.SetStateAction<FlinkCluster>>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  refetchClusters: () => Promise<void>;
}) {
  const [creatingPage, setCreatingPage] = useState(false);
  const [editingCluster, setEditingCluster] = useState<FlinkCluster | null>(null);
  const [statusOverrides, setStatusOverrides] = useState<Record<number, string>>({});
  const [editForm, setEditForm] = useState<FlinkClusterRequest>({
    clusterName: '',
    clusterType: 'standalone',
    address: 'http://host.docker.internal:8081',
    gatewayAddress: '',
    flinkVersion: '',
    description: '',
    status: 'RUNNING',
  });

  const updateCluster = useUpdateFlinkCluster();
  const deleteCluster = useDeleteFlinkCluster();
  const checkCluster = useCheckFlinkCluster();

  const [checking, setChecking] = useState(false);
  const visibleClusters = useMemo(
    () => clusters.map((cluster) => (
      cluster.id && statusOverrides[cluster.id]
        ? { ...cluster, status: statusOverrides[cluster.id] }
        : cluster
    )),
    [clusters, statusOverrides],
  );

  useEffect(() => {
    if (editingCluster) {
      setEditForm({
        clusterName: editingCluster.clusterName ?? '',
        clusterType: editingCluster.clusterType ?? 'standalone',
        address: editingCluster.address ?? '',
        gatewayAddress: editingCluster.gatewayAddress ?? '',
        flinkVersion: editingCluster.flinkVersion ?? '',
        description: editingCluster.description ?? '',
        status: editingCluster.status ?? 'RUNNING',
      });
    }
  }, [editingCluster]);

  async function handleUpdateCluster(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingCluster?.id) return;
    try {
      await updateCluster.mutateAsync({
        id: editingCluster.id,
        data: editForm,
      });
      setStatusOverrides((value) => {
        const next = { ...value };
        delete next[editingCluster.id!];
        return next;
      });
      setEditingCluster(null);
      await refetchClusters();
      toast.success('集群配置已更新');
    } catch (err: any) {
      toast.error(err.response?.data?.message || '更新集群失败');
    }
  }

  async function handleDelete(cluster: FlinkCluster) {
    if (!cluster.id) return;
    if (!window.confirm(`确认删除 Flink 集群「${cluster.clusterName ?? cluster.id}」？`)) return;
    try {
      await deleteCluster.mutateAsync({ id: cluster.id });
      setStatusOverrides((value) => {
        const next = { ...value };
        delete next[cluster.id!];
        return next;
      });
      await refetchClusters();
      toast.success('集群已删除');
    } catch (err: any) {
      toast.error(err.response?.data?.message || '删除集群失败');
    }
  }

  async function handleCheck(cluster: FlinkCluster) {
    if (!cluster.id) return;
    async function persistStatus(status: 'RUNNING' | 'UNREACHABLE') {
      await updateCluster.mutateAsync({
        id: cluster.id!,
        data: {
          clusterName: cluster.clusterName ?? '',
          clusterType: cluster.clusterType ?? 'standalone',
          address: cluster.address ?? '',
          flinkVersion: cluster.flinkVersion ?? '',
          description: cluster.description ?? '',
          status,
        },
      });
      setStatusOverrides((value) => ({
        ...value,
        [cluster.id!]: status,
      }));
    }

    setChecking(true);
    try {
      const ok = await checkCluster.mutateAsync({ id: cluster.id });
      const nextStatus = ok ? 'RUNNING' : 'UNREACHABLE';
      await persistStatus(nextStatus);
      if (ok) {
        toast.success(`集群「${cluster.clusterName}」连接正常`);
      } else {
        toast.error(`集群「${cluster.clusterName}」连接失败，请检查服务地址`);
      }
    } catch (err: any) {
      try {
        await persistStatus('UNREACHABLE');
      } catch {
        setStatusOverrides((value) => ({
          ...value,
          [cluster.id!]: 'UNREACHABLE',
        }));
      }
      toast.error('检查连通性失败');
    } finally {
      setChecking(false);
      await refetchClusters();
    }
  }

  if (editingCluster) {
    return (
      <div className="max-w-5xl space-y-6">
        <SettingsSectionHeader action={<Button onClick={() => setEditingCluster(null)}>返回列表</Button>} description="调整集群入口、类型、版本和状态。" title={`编辑集群 · ${editingCluster.clusterName ?? ''}`} />
        <SettingsCard title="集群信息">
          <form className="grid gap-3 p-5 lg:grid-cols-6" onSubmit={handleUpdateCluster}>
            <label className="lg:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">集群名称</span>
              <input required value={editForm.clusterName ?? ''} onChange={(event) => setEditForm({ ...editForm, clusterName: event.target.value })} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" />
            </label>
            <label>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">类型</span>
              <select value={editForm.clusterType ?? 'standalone'} onChange={(event) => setEditForm({ ...editForm, clusterType: event.target.value })} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10">
                <option value="standalone">standalone</option>
                <option value="yarn">yarn</option>
                <option value="k8s">k8s</option>
              </select>
            </label>
            <label className="lg:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">JobManager 地址</span>
              <input required value={editForm.address ?? ''} onChange={(event) => setEditForm({ ...editForm, address: event.target.value })} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" />
            </label>
            <label>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">版本</span>
              <input value={editForm.flinkVersion ?? ''} onChange={(event) => setEditForm({ ...editForm, flinkVersion: event.target.value })} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" />
            </label>
            <label className="lg:col-span-3">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">SQL Gateway 地址 (可选)</span>
              <input value={editForm.gatewayAddress ?? ''} onChange={(event) => setEditForm({ ...editForm, gatewayAddress: event.target.value })} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" placeholder="http://localhost:8083" />
            </label>
            <label className="lg:col-span-6">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">备注</span>
              <input value={editForm.description ?? ''} onChange={(event) => setEditForm({ ...editForm, description: event.target.value })} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" />
            </label>
            <div className="flex justify-end gap-2 lg:col-span-6">
              <Button onClick={() => setEditingCluster(null)} type="button">取消</Button>
              <Button disabled={updateCluster.isPending} type="submit" variant="primary">
                {updateCluster.isPending ? '保存中' : '保存变更'}
              </Button>
            </div>
          </form>
        </SettingsCard>
      </div>
    );
  }

  if (creatingPage) {
    return (
      <div className="max-w-5xl space-y-6">
        <SettingsSectionHeader action={<Button onClick={() => setCreatingPage(false)}>返回列表</Button>} description="管理运行集群入口、类型和版本信息。" title="添加集群" />
        <SettingsCard title="集群信息">
          <form className="grid gap-3 p-5 lg:grid-cols-6" onSubmit={async (e) => {
            try {
              await onSubmit(e);
              setCreatingPage(false);
              toast.success('集群已添加');
            } catch (err: any) {
              toast.error(err.response?.data?.message || err.message || '添加集群失败');
            }
          }}>
            <label className="lg:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">集群名称</span>
              <input required value={form.clusterName ?? ''} onChange={(event) => onFormChange((value) => ({ ...value, clusterName: event.target.value }))} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" placeholder="Local Standalone" />
            </label>
            <label>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">类型</span>
              <select value={form.clusterType ?? 'standalone'} onChange={(event) => onFormChange((value) => ({ ...value, clusterType: event.target.value }))} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10">
                <option value="standalone">standalone</option>
                <option value="yarn">yarn</option>
                <option value="k8s">k8s</option>
              </select>
            </label>
            <label className="lg:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">JobManager 地址</span>
              <input required value={form.address ?? ''} onChange={(event) => onFormChange((value) => ({ ...value, address: event.target.value }))} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" />
            </label>
            <label>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">版本</span>
              <input value={form.flinkVersion ?? ''} onChange={(event) => onFormChange((value) => ({ ...value, flinkVersion: event.target.value }))} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" placeholder="2.3.0" />
            </label>
            <label className="lg:col-span-3">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">SQL Gateway 地址 (可选)</span>
              <input value={form.gatewayAddress ?? ''} onChange={(event) => onFormChange((value) => ({ ...value, gatewayAddress: event.target.value }))} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" placeholder="http://localhost:8083" />
            </label>
            <label className="lg:col-span-6">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">备注</span>
              <input value={form.description ?? ''} onChange={(event) => onFormChange((value) => ({ ...value, description: event.target.value }))} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" placeholder="开发、测试或生产环境" />
            </label>
            {createError ? <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 lg:col-span-6">{createError instanceof Error ? createError.message : '添加失败'}</div> : null}
            <div className="flex justify-end gap-2 lg:col-span-6">
              <Button onClick={() => setCreatingPage(false)} type="button">取消</Button>
              <Button disabled={creating} type="submit" variant="primary">{creating ? '添加中' : '保存集群'}</Button>
            </div>
          </form>
        </SettingsCard>
      </div>
    );
  }
  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader action={<Button onClick={() => setCreatingPage(true)} variant="primary">添加集群</Button>} description="维护作业运行集群、入口地址和版本信息。新增集群会直接写入后端。" title="集群配置" />
      <SettingsCard title="集群列表">
        <div className="p-5">
          <ClusterTable
            data={visibleClusters}
            onEdit={setEditingCluster}
            onDelete={handleDelete}
            onCheck={handleCheck}
            checking={checking}
          />
        </div>
      </SettingsCard>
    </div>
  );
}

interface ClusterTableProps {
  data: FlinkCluster[];
  onEdit?: (row: FlinkCluster) => void;
  onDelete?: (row: FlinkCluster) => void;
  onCheck?: (row: FlinkCluster) => void;
  checking?: boolean;
}

function ClusterTable({ data, onEdit, onDelete, onCheck, checking }: ClusterTableProps) {
  const statusTone = (status?: string): 'success' | 'warning' | 'danger' | 'info' | 'neutral' => {
    if (!status) return 'neutral';
    if (['RUNNING', 'UP', 'ACTIVE'].includes(status)) return 'success';
    if (['CREATED', 'PENDING', 'STOPPED'].includes(status)) return 'warning';
    if (['FAILED', 'UNREACHABLE', 'ERROR'].includes(status)) return 'danger';
    return 'info';
  };

  const columns = useMemo<ColumnDef<FlinkCluster>[]>(
    () => [
      { accessorKey: 'clusterName', header: '集群名称' },
      { accessorKey: 'clusterType', header: '部署类型' },
      {
        accessorKey: 'address',
        header: '服务地址 (JobManager)',
        cell: ({ row }) => (
          <code className="text-xs bg-slate-50 px-1.5 py-0.5 rounded border border-slate-200/40 font-mono text-slate-600 truncate max-w-[240px] block" title={row.original.address}>
            {row.original.address}
          </code>
        ),
      },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status}</Badge>,
      },
      { accessorKey: 'flinkVersion', header: 'Flink 版本' },
      {
        id: 'actions',
        header: '操作',
        cell: ({ row }) => (
          <div className="flex items-center gap-1.5">
            {onCheck && (
              <Button
                onClick={() => onCheck(row.original)}
                disabled={checking}
                className="h-8 w-8 p-0 rounded-lg flex items-center justify-center hover:bg-slate-100 border border-slate-200"
                title="测试连通性"
              >
                <Activity className="h-4 w-4 text-slate-500" />
              </Button>
            )}
            {onEdit && (
              <Button
                onClick={() => onEdit(row.original)}
                className="h-8 w-8 p-0 rounded-lg flex items-center justify-center"
                title="编辑配置"
              >
                <Pencil className="h-4 w-4" />
              </Button>
            )}
            {onDelete && (
              <Button
                onClick={() => onDelete(row.original)}
                className="h-8 w-8 p-0 rounded-lg flex items-center justify-center text-rose-600 hover:text-rose-700 hover:bg-rose-50 border-rose-100 hover:border-rose-200"
                title="删除集群"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            )}
          </div>
        ),
      },
    ],
    [onEdit, onDelete, onCheck, checking],
  );
  return <DataTable columns={columns} data={data} searchPlaceholder="搜索集群" />;
}

function UserManagementSettings() {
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
    <div className="max-w-4xl space-y-6">
      <SettingsSectionHeader action={<Button onClick={openCreate} variant="primary" className="h-9 px-4 text-xs font-bold shadow-sm">新增用户</Button>} description={`管理当前组织「${selectedOrg}」下的控制台账号、角色分配和登录状态。`} title="用户管理" />
      {formOpen ? (
        <SettingsCard title={editing ? '编辑账号' : '新增账号'}>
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
            <label>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">角色</span>
              <select
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                value={form.role}
                onChange={(event) => setForm((current) => ({ ...current, role: event.target.value as 'ADMIN' | 'USER' }))}
              >
                <option value="ADMIN">管理员</option>
                <option value="USER">成员</option>
              </select>
            </label>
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
            <label>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">状态</span>
              <select
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                value={String(form.status)}
                onChange={(event) => setForm((current) => ({ ...current, status: Number(event.target.value) }))}
              >
                <option value="1">启用</option>
                <option value="0">停用</option>
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2 px-5 py-4">
            <Button onClick={closeForm} className="h-9 px-4 text-xs font-bold">取消</Button>
            <Button variant="primary" onClick={() => void handleSubmit()} disabled={createUser.isPending || updateUser.isPending} className="h-9 px-4 text-xs font-bold shadow-sm">
              {editing ? '保存' : '创建'}
            </Button>
          </div>
        </SettingsCard>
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
              <Users className="h-6 w-6 text-primary" />
            </div>
            <p className="text-sm font-medium text-foreground">暂无用户</p>
            <p className="text-xs text-muted-foreground">添加当前组织的第一个控制台用户</p>
          </div>
        ) : (
          rows.map((user) => (
            <div key={user.id} className="group flex items-center justify-between rounded-xl border border-border-subtle bg-white px-5 py-4 shadow-card">
              <div className="flex min-w-0 flex-1 items-center gap-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-zinc-100 text-muted-foreground transition-colors group-hover:bg-white group-hover:text-primary">
                  <UserRound className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-bold text-foreground">{user.nickname || user.username}</span>
                    <Badge className={user.role === 'ADMIN' ? 'h-4 text-[10px] font-black' : 'h-4 border border-zinc-200 bg-zinc-100 px-1.5 text-[10px] font-black text-muted-foreground'} tone={user.role === 'ADMIN' ? 'info' : 'neutral'}>
                      {user.role === 'ADMIN' ? '管理员' : '成员'}
                    </Badge>
                    <Badge tone={user.status === 1 ? 'success' : 'neutral'}>{user.status === 1 ? '启用' : '停用'}</Badge>
                  </div>
                  <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                    {[
                      user.username
                        ? user.username.includes('@')
                          ? user.username
                          : `@${user.username}`
                        : null,
                      user.email && user.email !== user.username ? user.email : null,
                      user.lastLoginAt ? `最后登录 ${user.lastLoginAt.replace('T', ' ').slice(0, 16)}` : '未登录',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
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

function PermissionSettings() {
  const [activeGroupLabel, setActiveGroupLabel] = useState(PERMISSION_GROUPS[0].label);
  const [grants, setGrants] = useState<Set<string>>(() => buildPermissionDefaults(PERMISSION_GROUPS));
  const defaults = useMemo(() => buildPermissionDefaults(PERMISSION_GROUPS), []);

  const activeGroup = useMemo(
    () => PERMISSION_GROUPS.find((group) => group.label === activeGroupLabel) ?? PERMISSION_GROUPS[0],
    [activeGroupLabel],
  );

  const isDirty = useMemo(() => {
    if (grants.size !== defaults.size) return true;
    for (const key of grants) {
      if (!defaults.has(key)) return true;
    }
    return false;
  }, [defaults, grants]);

  const hasPermission = (capKey: string, roleKey: PermissionRole['key']) => grants.has(`${capKey}|${roleKey}`);
  const isLocked = (cap: PermissionCap, role: PermissionRole) => Boolean(role.locked || cap.baseline);

  function togglePermission(cap: PermissionCap, role: PermissionRole) {
    if (isLocked(cap, role)) return;
    setGrants((current) => {
      const next = new Set(current);
      const key = `${cap.key}|${role.key}`;
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function restoreDefaults() {
    setGrants(buildPermissionDefaults(PERMISSION_GROUPS));
    toast.success('已恢复默认权限矩阵');
  }

  function savePermissions() {
    toast.success('权限矩阵已保存到前端演示状态');
  }

  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader
        action={
          <>
            <Button className="h-9 gap-1.5 px-3 text-xs font-bold" onClick={restoreDefaults}>
              <RotateCcw className="h-3.5 w-3.5" />
              恢复默认
            </Button>
            <Button className="h-9 px-4 text-xs font-bold shadow-sm" disabled={!isDirty} onClick={savePermissions} variant="primary">
              保存更改
            </Button>
          </>
        }
        description="参考 OwlApi 的权限矩阵样式，按栏目维护租户级角色的查看与管理能力。"
        title="权限管理"
      />

      <div className="flex items-start gap-2 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/80" />
        <p className="leading-5">
          <span className="font-bold text-foreground">管理员</span> 默认拥有全部权限且不可取消
          <Lock className="mx-1 inline h-3 w-3 -translate-y-px" />
          。
          各模块的查看权限为基础能力，普通用户默认可见。平台管理仍由超级管理员单独控制，不在当前租户矩阵内编辑。
        </p>
      </div>

      <div className="flex gap-6">
        <div className="w-48 shrink-0 border-r border-border-subtle pr-4">
          {PERMISSION_GROUPS.map((group, index) => {
            const Icon = group.icon;
            const prevSection = index > 0 ? PERMISSION_GROUPS[index - 1].section : undefined;
            const showSectionHeader = index === 0 || prevSection !== group.section;
            const active = group.label === activeGroupLabel;

            return (
              <div key={group.label}>
                {showSectionHeader ? (
                  <div className="px-2 pb-1 pt-3 text-[10px] font-black uppercase tracking-widest text-muted-foreground/60">
                    {group.section}
                  </div>
                ) : null}
                <button
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-bold transition-all',
                    active
                      ? 'border-primary/20 bg-primary/5 text-primary shadow-sm'
                      : 'border-transparent text-muted-foreground hover:bg-zinc-50 hover:text-foreground',
                  )}
                  onClick={() => setActiveGroupLabel(group.label)}
                  type="button"
                >
                  <Icon className={cn('h-3.5 w-3.5', active ? 'text-primary' : 'text-muted-foreground')} />
                  <span className="truncate">{group.label}</span>
                </button>
              </div>
            );
          })}
        </div>

        <div className="min-w-0 flex-1">
          <section className="overflow-hidden rounded-xl border border-border-subtle bg-white shadow-card">
            <div
              className="grid items-end gap-0 border-b border-border-subtle bg-zinc-50/60 px-5 py-3"
              style={{ gridTemplateColumns: `minmax(0,1fr) repeat(${PERMISSION_ROLES.length}, 136px)` }}
            >
              <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500">
                {activeGroup.label} 模块 / 操作
              </span>
              {PERMISSION_ROLES.map((role) => (
                <div key={role.key} className="px-1 text-center">
                  <div className="flex items-center justify-center gap-1">
                    <span className="text-xs font-bold text-foreground">{role.label}</span>
                    {role.locked ? <Lock className="h-3 w-3 text-muted-foreground" /> : null}
                  </div>
                  <span className="text-[10px] font-medium text-muted-foreground">{role.hint}</span>
                </div>
              ))}
            </div>

            <div className="divide-y divide-border-subtle/50">
              {activeGroup.caps.map((cap) => (
                <div
                  key={cap.key}
                  className="grid items-center gap-0 px-5 py-3.5 transition-colors hover:bg-zinc-50/40"
                  style={{ gridTemplateColumns: `minmax(0,1fr) repeat(${PERMISSION_ROLES.length}, 136px)` }}
                >
                  <div className="min-w-0 pr-4">
                    <p className="truncate text-sm font-semibold text-foreground">{cap.label}</p>
                    {cap.desc ? <p className="mt-1 text-[11px] leading-5 text-muted-foreground">{cap.desc}</p> : null}
                  </div>

                  {PERMISSION_ROLES.map((role) => {
                    const locked = isLocked(cap, role);
                    const checked = role.locked ? true : hasPermission(cap.key, role.key);
                    return (
                      <div key={`${cap.key}-${role.key}`} className="flex justify-center">
                        <label
                          className={cn(
                            'flex h-6 w-6 items-center justify-center rounded border transition-colors',
                            checked
                              ? 'border-primary/25 bg-primary/10 text-primary'
                              : 'border-slate-200 bg-white text-transparent',
                            locked ? 'cursor-not-allowed opacity-70' : 'cursor-pointer hover:border-primary/30 hover:bg-primary/5',
                          )}
                        >
                          <input
                            checked={checked}
                            className="sr-only"
                            disabled={locked}
                            onChange={() => togglePermission(cap, role)}
                            type="checkbox"
                          />
                          <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 16 16">
                            <path d="M3.5 8.5 6.5 11.5 12.5 4.5" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" />
                          </svg>
                        </label>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>

          <p className="mt-4 text-[11px] leading-5 text-muted-foreground">
            当前版本仍以角色档位为后端真实门控，这里先把权限管理前端做成 OwlApi 同类矩阵界面，用于统一系统设置的设计语言与后续 RBAC 演进。
          </p>
        </div>
      </div>
    </div>
  );
}

function GlobalSettings() {
  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader action={<Button variant="primary" className="h-9 px-4 text-xs font-bold shadow-sm">保存更改</Button>} description="配置系统级默认值，影响创建资源和运维流程。" title="全局配置" />
      <SettingsCard title="运行默认值">
        <SettingsRow label="默认并行度" description="创建 Flink 作业未显式配置时采用的并行度。"><input className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-3 text-right text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" defaultValue="1" type="number" /></SettingsRow>
        <SettingsRow label="Savepoint 保留数量" description="每个作业保留最近的 Savepoint 记录数。"><input className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-3 text-right text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" defaultValue="10" type="number" /></SettingsRow>
        <SettingsRow label="失败自动告警" description="作业失败或集群不可达时自动发送告警。"><Toggle checked /></SettingsRow>
      </SettingsCard>
    </div>
  );
}
