'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { usePathname } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Bell,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Server,
  Users,
  X,
} from 'lucide-react';
import {
  type FlinkCluster,
  type FlinkClusterRequest,
  useCreateFlinkCluster,
  useListFlinkClusters,
} from '@/lib/sdk';
import { useUIStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { Badge, Button, Field, Toggle } from '@/components/ui';
import { DataTable } from '@/components/data-table';

type SettingsTabKey = 'alerts' | 'clusters' | 'users' | 'permissions' | 'global';

const settingsTabs: Array<{
  key: SettingsTabKey;
  label: string;
  description: string;
  group: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'global', label: '全局配置', description: '系统级默认参数', group: '配置', icon: SlidersHorizontal },
  { key: 'clusters', label: '集群配置', description: '运行集群与连通性', group: '基础资源', icon: Server },
  { key: 'users', label: '用户管理', description: '账号、状态与登录信息', group: '访问控制', icon: Users },
  { key: 'permissions', label: '权限管理', description: '角色与操作权限', group: '访问控制', icon: ShieldCheck },
  { key: 'alerts', label: '告警渠道', description: '通知方式与告警路由', group: '通知', icon: Bell },
];

export function SettingsModal() {
  const { settingsOpen: open, setSettingsOpen: onOpenChange } = useUIStore();
  const [activeTab, setActiveTab] = useState<SettingsTabKey>('global');

  const clusters = useListFlinkClusters({ query: { enabled: open } });
  const createCluster = useCreateFlinkCluster();

  const [form, setForm] = useState<FlinkCluster>({
    clusterName: '',
    clusterType: 'standalone',
    address: '',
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
      flinkVersion: form.flinkVersion?.trim(),
      description: form.description?.trim(),
      status: form.status ?? 'RUNNING',
    };
    await createCluster.mutateAsync({
      data,
    });
    setForm({
      clusterName: '',
      clusterType: 'standalone',
      address: '',
      flinkVersion: '',
      description: '',
      status: 'RUNNING',
    });
    void clusters.refetch();
  }

  if (!open) return null;

  const active = settingsTabs.find((tab) => tab.key === activeTab) ?? settingsTabs[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-[4px]">
      <div className="flex h-[min(760px,88vh)] w-full max-w-6xl overflow-hidden rounded-xl border border-slate-200/50 bg-white shadow-[0_24px_60px_-15px_rgba(15,23,42,0.15)] animate-in fade-in-50 zoom-in-95 duration-200">
        <aside className="hidden w-60 shrink-0 border-r border-slate-200/55 bg-slate-50/20 p-5 md:block">
          <div className="mb-6 flex items-start justify-between gap-3 px-1">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <Settings className="h-4 w-4 text-primary" />
                系统设置
              </div>
            </div>
          </div>
          <nav className="space-y-1">
            {settingsTabs.map((tab, index) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.key;
              const showGroup = index === 0 || tab.group !== settingsTabs[index - 1].group;
              return (
                <div key={tab.key}>
                  {showGroup ? (
                    <div className="px-3 pb-1.5 pt-3.5 text-[9px] font-extrabold uppercase tracking-[0.2em] text-slate-400">
                      {tab.group}
                    </div>
                  ) : null}
                  <button
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition duration-200 border',
                      selected
                        ? 'bg-white text-primary shadow-sm border border-slate-200/50 font-bold'
                        : 'text-slate-500 hover:bg-white/80 hover:text-slate-800 hover:border-slate-200/40 border-transparent',
                    )}
                    onClick={() => setActiveTab(tab.key)}
                  >
                    <Icon className="h-4.5 w-4.5 shrink-0" />
                    <span className="text-xs font-bold">{tab.label}</span>
                  </button>
                </div>
              );
            })}
          </nav>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-16 shrink-0 items-center justify-between border-b border-slate-200/55 px-6">
            <div>
              <h2 className="text-sm font-bold text-slate-800">{active.label}</h2>
              <p className="text-xs font-semibold text-slate-400">{active.description}</p>
            </div>
            <button
              aria-label="关闭系统设置"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
              onClick={() => onOpenChange(false)}
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex gap-2 overflow-x-auto border-b border-slate-200/55 px-6 py-3.5 md:hidden">
            {settingsTabs.map((tab) => (
              <button
                key={tab.key}
                className={cn(
                  'h-8 shrink-0 rounded-lg px-3 text-xs font-semibold border transition duration-150',
                  activeTab === tab.key ? 'bg-primary/5 text-primary border-primary/10 shadow-sm' : 'text-slate-500 border-transparent hover:bg-slate-50',
                )}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            {activeTab === 'alerts' && <AlertChannelsSettings />}
            {activeTab === 'clusters' && (
              <ClusterSettings
                clusters={clusters.data ?? []}
                createError={createCluster.error}
                creating={createCluster.isPending}
                form={form}
                onFormChange={setForm}
                onSubmit={handleCreateCluster}
              />
            )}
            {activeTab === 'users' && <UserManagementSettings />}
            {activeTab === 'permissions' && <PermissionSettings />}
            {activeTab === 'global' && <GlobalSettings />}
          </div>
        </section>
      </div>
    </div>
  );
}

function SettingsSectionHeader({
  action,
  description,
  title,
}: {
  action?: React.ReactNode;
  description: string;
  title: string;
}) {
  return (
    <div className="mb-6 flex items-start justify-between gap-4">
      <div>
        <h3 className="text-lg font-semibold tracking-tight text-slate-950">{title}</h3>
        <p className="mt-1 text-sm leading-6 text-slate-500">{description}</p>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

function SettingsCard({ children, title }: { children: React.ReactNode; title: string }) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200/60 bg-white shadow-sm">
      <div className="border-b border-slate-200/60 bg-slate-50/70 px-5 py-3">
        <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-slate-500">{title}</span>
      </div>
      <div className="divide-y divide-slate-200/60">{children}</div>
    </section>
  );
}

function SettingsRow({ children, description, label }: { children: React.ReactNode; description: string; label: string }) {
  return (
    <div className="flex flex-col gap-3 px-5 py-4 md:flex-row md:items-center md:justify-between">
      <div className="min-w-0 md:mr-8">
        <p className="text-sm font-semibold text-slate-950">{label}</p>
        <p className="mt-0.5 text-sm leading-6 text-slate-500">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function AlertChannelsSettings() {
  const [creating, setCreating] = useState(false);
  const channels = [
    ['DingTalk Ops', 'DINGTALK', '作业失败、集群不可达', '启用'],
    ['SRE Webhook', 'WEBHOOK', '高优先级运行告警', '启用'],
    ['Email Default', 'EMAIL', '日报与低优先级通知', '停用'],
  ];
  if (creating) {
    return (
      <div className="max-w-5xl space-y-6">
        <SettingsSectionHeader action={<Button onClick={() => setCreating(false)}>返回列表</Button>} description="新增一个可被作业和资源健康检查引用的告警通知渠道。" title="新增告警渠道" />
        <SettingsCard title="渠道配置">
          <div className="grid gap-3 p-5 md:grid-cols-2">
            <Field label="渠道名称" placeholder="Production DingTalk" />
            <label>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">渠道类型</span>
              <select className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10">
                <option>DingTalk</option>
                <option>Webhook</option>
                <option>Email</option>
                <option>Slack</option>
              </select>
            </label>
            <Field label="Webhook / SMTP" placeholder="https://..." />
            <Field label="签名密钥" placeholder="secret" />
          </div>
          <div className="flex justify-end gap-2 px-5 py-4">
            <Button onClick={() => setCreating(false)}>取消</Button>
            <Button variant="primary">保存渠道</Button>
          </div>
        </SettingsCard>
      </div>
    );
  }
  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader action={<Button onClick={() => setCreating(true)} variant="primary">新增渠道</Button>} description="维护组织级通知方式，供作业发布、运行状态和资源健康检查引用。" title="告警渠道" />
      <SettingsCard title="渠道列表">
        {channels.map(([name, type, scope, state]) => (
          <div key={name} className="flex items-center justify-between gap-4 px-5 py-4">
            <div>
              <div className="text-sm font-semibold text-slate-950">{name}</div>
              <div className="mt-1 text-xs text-slate-500">{type} · {scope}</div>
            </div>
            <div className="flex items-center gap-3">
              <Badge tone={state === '启用' ? 'success' : 'neutral'}>{state}</Badge>
              <Button>测试</Button>
            </div>
          </div>
        ))}
      </SettingsCard>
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
}: {
  clusters: FlinkCluster[];
  createError: unknown;
  creating: boolean;
  form: FlinkCluster;
  onFormChange: React.Dispatch<React.SetStateAction<FlinkCluster>>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [creatingPage, setCreatingPage] = useState(false);
  const [editingCluster, setEditingCluster] = useState<FlinkCluster | null>(null);
  if (editingCluster) {
    return (
      <div className="max-w-5xl space-y-6">
        <SettingsSectionHeader action={<Button onClick={() => setEditingCluster(null)}>返回列表</Button>} description="调整集群入口、类型、版本和状态。" title={`编辑集群 · ${editingCluster.clusterName ?? ''}`} />
        <SettingsCard title="集群信息">
          <div className="grid gap-3 p-5 lg:grid-cols-6">
            <Field label="集群名称" placeholder={editingCluster.clusterName ?? 'Local Standalone'} />
            <Field label="类型" placeholder={editingCluster.clusterType ?? 'standalone'} />
            <Field label="JobManager 地址" placeholder={editingCluster.address ?? 'http://localhost:8081'} />
            <Field label="版本" placeholder={editingCluster.flinkVersion ?? '2.0.0'} />
            <Field label="状态" placeholder={editingCluster.status ?? 'CREATED'} />
            <div className="flex items-end"><Button className="h-9 w-full rounded-lg" variant="primary">保存变更</Button></div>
          </div>
        </SettingsCard>
      </div>
    );
  }
  if (creatingPage) {
    return (
      <div className="max-w-5xl space-y-6">
        <SettingsSectionHeader action={<Button onClick={() => setCreatingPage(false)}>返回列表</Button>} description="登记运行集群入口、类型和版本信息。" title="添加集群" />
        <SettingsCard title="集群信息">
          <form className="grid gap-3 p-5 lg:grid-cols-6" onSubmit={(e) => {
            onSubmit(e);
            setCreatingPage(false);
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
                <option value="kubernetes">kubernetes</option>
              </select>
            </label>
            <label className="lg:col-span-2">
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">JobManager 地址</span>
              <input required value={form.address ?? ''} onChange={(event) => onFormChange((value) => ({ ...value, address: event.target.value }))} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" placeholder="http://localhost:8081" />
            </label>
            <label>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">版本</span>
              <input value={form.flinkVersion ?? ''} onChange={(event) => onFormChange((value) => ({ ...value, flinkVersion: event.target.value }))} className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" placeholder="2.0.0" />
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
        <div className="p-5"><ClusterTable data={clusters} onEdit={setEditingCluster} /></div>
      </SettingsCard>
    </div>
  );
}

function UserManagementSettings() {
  const [creating, setCreating] = useState(false);
  const users = [
    ['Administrator', 'admin', 'ADMIN', '启用', '刚刚'],
    ['Operator', 'operator', 'OPERATOR', '启用', '未登录'],
    ['Viewer', 'viewer', 'VIEWER', '停用', '未登录'],
  ];
  if (creating) {
    return (
      <div className="max-w-5xl space-y-6">
        <SettingsSectionHeader action={<Button onClick={() => setCreating(false)}>返回列表</Button>} description="创建控制台用户并分配默认角色。" title="邀请用户" />
        <SettingsCard title="账号信息">
          <div className="grid gap-3 p-5 md:grid-cols-2">
            <Field label="用户名" placeholder="jane" />
            <Field label="邮箱" placeholder="jane@example.com" type="email" />
            <Field label="昵称" placeholder="Jane Ops" />
            <label>
              <span className="mb-1.5 block text-xs font-semibold text-slate-500">默认角色</span>
              <select className="h-9 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15">
                <option>OPERATOR</option>
                <option>ADMIN</option>
                <option>VIEWER</option>
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2 px-5 py-4">
            <Button onClick={() => setCreating(false)}>取消</Button>
            <Button variant="primary">创建账号</Button>
          </div>
        </SettingsCard>
      </div>
    );
  }
  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader action={<Button onClick={() => setCreating(true)} variant="primary">邀请用户</Button>} description="管理控制台账号、角色分配和登录状态。" title="用户管理" />
      <SettingsCard title="账号列表">
        {users.map(([name, username, role, state, loginAt]) => (
          <div key={username} className="grid gap-3 px-5 py-4 md:grid-cols-[1.4fr_1fr_0.8fr_0.8fr_auto] md:items-center">
            <div><div className="text-sm font-semibold text-slate-950">{name}</div><div className="text-xs text-slate-500">@{username}</div></div>
            <span className="text-sm text-slate-600">{role}</span>
            <Badge tone={state === '启用' ? 'success' : 'neutral'}>{state}</Badge>
            <span className="text-sm text-slate-500">{loginAt}</span>
            <Button>编辑</Button>
          </div>
        ))}
      </SettingsCard>
    </div>
  );
}

function PermissionSettings() {
  const rows = [
    ['ADMIN', true, true, true, true],
    ['OPERATOR', true, true, true, false],
    ['VIEWER', true, false, false, false],
  ] as const;
  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader action={<Button variant="primary">保存权限</Button>} description="按角色控制资源查看、作业发布、配置变更和用户管理权限。" title="权限管理" />
      <SettingsCard title="角色权限矩阵">
        <div className="grid grid-cols-5 gap-px bg-slate-200 text-sm">
          {['角色', '资源查看', '作业发布', '配置变更', '用户管理'].map((header) => <div key={header} className="bg-slate-50 px-4 py-3 font-semibold text-slate-600">{header}</div>)}
          {rows.flatMap(([role, read, deploy, config, users]) => [
            <div key={`${role}-role`} className="bg-white px-4 py-3 font-semibold text-slate-950">{role}</div>,
            <div key={`${role}-read`} className="bg-white px-4 py-3"><Toggle checked={read} /></div>,
            <div key={`${role}-deploy`} className="bg-white px-4 py-3"><Toggle checked={deploy} /></div>,
            <div key={`${role}-config`} className="bg-white px-4 py-3"><Toggle checked={config} /></div>,
            <div key={`${role}-users`} className="bg-white px-4 py-3"><Toggle checked={users} /></div>,
          ])}
        </div>
      </SettingsCard>
      <SettingsCard title="安全策略">
        <SettingsRow label="管理员二次确认" description="高风险操作需要管理员再次确认。"><Toggle checked /></SettingsRow>
        <SettingsRow label="最小权限默认值" description="新用户默认只授予查看权限。"><Toggle checked /></SettingsRow>
      </SettingsCard>
    </div>
  );
}

function GlobalSettings() {
  return (
    <div className="max-w-5xl space-y-6">
      <SettingsSectionHeader action={<Button variant="primary">保存更改</Button>} description="配置系统级默认值，影响新建资源和运维流程。" title="全局配置" />
      <SettingsCard title="运行默认值">
        <SettingsRow label="默认并行度" description="新建 Flink 作业未显式配置时采用的并行度。"><input className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-3 text-right text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" defaultValue="1" type="number" /></SettingsRow>
        <SettingsRow label="Savepoint 保留数量" description="每个作业保留最近的 Savepoint 记录数。"><input className="h-9 w-28 rounded-lg border border-slate-200 bg-white px-3 text-right text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10" defaultValue="10" type="number" /></SettingsRow>
        <SettingsRow label="失败自动告警" description="作业失败或集群不可达时自动发送告警。"><Toggle checked /></SettingsRow>
      </SettingsCard>
      <SettingsCard title="系统安全">
        <SettingsRow label="Token 有效期" description="用户登录后访问令牌的默认有效时间。"><select className="h-9 w-36 rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition duration-200 focus:border-primary focus:ring-4 focus:ring-primary/10"><option>24 小时</option><option>8 小时</option><option>7 天</option></select></SettingsRow>
        <SettingsRow label="审计日志" description="记录登录、发布、配置变更和删除操作。"><Toggle checked /></SettingsRow>
      </SettingsCard>
    </div>
  );
}

function ClusterTable({ data, onEdit }: { data: FlinkCluster[]; onEdit?: (row: FlinkCluster) => void }) {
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
      { accessorKey: 'address', header: '服务地址 (JobManager)' },
      {
        accessorKey: 'status',
        header: '状态',
        cell: ({ row }) => <Badge tone={statusTone(row.original.status)}>{row.original.status}</Badge>,
      },
      { accessorKey: 'flinkVersion', header: 'Flink 版本' },
      ...(onEdit
        ? [{
            id: 'actions',
            header: '操作',
            cell: ({ row }) => <Button onClick={() => onEdit(row.original)}>编辑</Button>,
          } satisfies ColumnDef<FlinkCluster>]
        : []),
    ],
    [onEdit],
  );
  return <DataTable columns={columns} data={data} searchPlaceholder="搜索集群" />;
}
