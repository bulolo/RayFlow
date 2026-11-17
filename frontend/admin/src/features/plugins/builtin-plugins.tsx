'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Boxes, DatabaseZap, GitBranch, GitCompare, ListOrdered, Loader2, PlugZap, RefreshCw, Settings2, Trash2 } from 'lucide-react';
import { toast } from '@/lib/toast';
import {
  installBuiltinPlugin,
  uninstallBuiltinPlugin,
  useListBuiltinPlugins,
  useListPlatformBuiltinPlugins,
  useGetPlatformSystemInfo,
  useRebuildJobLineage,
  type BuiltinPluginResponse,
  type PlatformBuiltinPluginResponse,
} from '@/shared/api';
import { Button, ConfirmModal, SectionHeader } from '@/components/ui';
import { LicenseFeatureNotice } from '@/components/license-feature-notice';
import { ApiError } from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { isPlatformSuperAdmin } from '@/shared/auth/roles';
import { useAuthStore } from '@/stores/auth-store';
import { useTenantStore } from '@/stores/tenant-store';
import { useWorkspacePermissions, hasWorkspacePermission } from '@/shared/auth/workspace-permissions';
import { JobDifferenceComparisonConfigModal } from './job-difference-comparison-config-modal';
import { StreamParkMigrationConfigModal } from './streampark-migration-config-modal';
import { StreamParkMigrationModal } from './streampark-migration-modal';
import { RayFlowMigrationModal } from './rayflow-migration-modal';
import { SqlLineagePluginPanel } from './sql-lineage-plugin-panel';
import { JobStartupOrderModal } from './job-startup-order-modal';

const PLUGIN_META = {
  'job-difference-comparison': {
    icon: GitCompare,
    actionLabel: '进入差异对比',
  },
  'rayflow-migration': {
    icon: DatabaseZap,
    actionLabel: '执行迁移',
  },
  'streampark-migration': {
    icon: DatabaseZap,
    actionLabel: '执行迁移',
  },
  'flink-sql-lineage': {
    icon: GitBranch,
    actionLabel: '表血缘',
  },
} as const;

type DisplayPlugin = PlatformBuiltinPluginResponse & Partial<Pick<
  BuiltinPluginResponse,
  'configurationHint' | 'entryPath' | 'installed' | 'installedVersion'
>>;
type ConfigurablePluginKey = 'job-difference-comparison' | 'streampark-migration' | 'rayflow-migration';

export function BuiltinPlugins({ scope }: { scope: 'platform' | 'workspace' }) {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pendingUninstall, setPendingUninstall] = useState<DisplayPlugin | null>(null);
  const [streamParkOpen, setStreamParkOpen] = useState(false);
  const [rayFlowOpen, setRayFlowOpen] = useState(false);
  const [lineageOpen, setLineageOpen] = useState(false);
  const [startupOrderOpen, setStartupOrderOpen] = useState(false);
  const [configPluginKey, setConfigPluginKey] = useState<ConfigurablePluginKey | null>(null);
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedConfiguration = searchParams.get('configure');
  const selectedTenantSlug = useTenantStore((state) => (
    scope === 'workspace' ? state.selectedTenantSlug : null
  ));
  const workspacePermissions = useWorkspacePermissions();
  const rebuildLineage = useRebuildJobLineage();
  const user = useAuthStore((state) => state.user);
  const canManageWorkspacePlugins = scope === 'platform'
    ? isPlatformSuperAdmin(user)
    : hasWorkspacePermission(workspacePermissions.data, 'plugin:manage');
  const canRebuildLineage = hasWorkspacePermission(workspacePermissions.data, 'flink-job:update');
  const canReadJobs = hasWorkspacePermission(workspacePermissions.data, 'flink-job:read');
  const canMigratePlugins = hasWorkspacePermission(workspacePermissions.data, 'plugin:migrate');
  const canReadPlugins = hasWorkspacePermission(workspacePermissions.data, 'plugin:read');
  const canTransferJobs = hasWorkspacePermission(workspacePermissions.data, 'flink-job:transfer');
  const handleRebuildLineage = async () => {
    try {
      const result = await rebuildLineage.mutateAsync();
      toast.success(`已扫描 ${result.processedJobCount ?? 0} 个受支持且启用血缘的作业，生成 ${result.relationCount ?? 0} 条表关系`);
    } catch (error) {
      toast.error(getErrorMessage(error, '生成数据血缘失败'));
    }
  };
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPendingUninstall(null);
      setStreamParkOpen(false);
      setRayFlowOpen(false);
      setLineageOpen(false);
      setConfigPluginKey(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedTenantSlug]);
  const platformPlugins = useListPlatformBuiltinPlugins({ query: { enabled: scope === 'platform' } });
  const systemInfo = useGetPlatformSystemInfo({ query: { staleTime: 30_000 } });
  const paidPluginEnabled = systemInfo.data?.system?.licenseFeatures?.includes('plugin_job_difference_comparison');
  const workspacePlugins = useListBuiltinPlugins({
    query: {
      enabled: scope === 'workspace',
      queryKey: ['listBuiltinPlugins', selectedTenantSlug ?? 'default'],
    },
  });
  const plugins: DisplayPlugin[] = scope === 'platform'
    ? (platformPlugins.data ?? [])
    : (workspacePlugins.data ?? []);
  const marketLoading = scope === 'platform' ? platformPlugins.isLoading : workspacePlugins.isLoading;
  const loadError = scope === 'platform' ? platformPlugins.error : workspacePlugins.error;
  const licenseError = loadError instanceof ApiError && loadError.status === 403 && loadError.message.includes('plugins');
  const refetchPlugins = scope === 'platform' ? platformPlugins.refetch : workspacePlugins.refetch;
  const requestedPluginInstalled = plugins.some((plugin) => (
    plugin.pluginKey === requestedConfiguration && plugin.installed
  ));
  useEffect(() => {
    if (scope === 'workspace' && canManageWorkspacePlugins && requestedPluginInstalled
        && (requestedConfiguration === 'job-difference-comparison' || requestedConfiguration === 'streampark-migration' || requestedConfiguration === 'rayflow-migration')) {
      const timer = window.setTimeout(() => setConfigPluginKey(requestedConfiguration as ConfigurablePluginKey), 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [canManageWorkspacePlugins, requestedConfiguration, requestedPluginInstalled, scope]);

  async function install(plugin: DisplayPlugin) {
    if (!plugin.pluginKey) return;
    setBusyKey(plugin.pluginKey);
    try {
      await installBuiltinPlugin(plugin.pluginKey);
      await refetchPlugins();
      toast.success(`已将“${plugin.name}”添加到当前工作空间`);
    } catch (error) {
      toast.error(error instanceof ApiError && error.status === 403 && error.message.includes('plugins')
        ? '插件功能需要企业版授权'
        : getErrorMessage(error, '安装插件失败'));
    } finally {
      setBusyKey(null);
    }
  }

  async function uninstall(plugin: DisplayPlugin) {
    if (!plugin.pluginKey) return;
    setBusyKey(plugin.pluginKey);
    try {
      await uninstallBuiltinPlugin(plugin.pluginKey);
      await refetchPlugins();
      setPendingUninstall(null);
      toast.success(`已从当前工作空间移除“${plugin.name}”`);
    } catch (error) {
      toast.error(error instanceof ApiError && error.status === 403 && error.message.includes('plugins')
        ? '插件功能需要企业版授权'
        : getErrorMessage(error, '卸载插件失败'));
    } finally {
      setBusyKey(null);
    }
  }

  function closeRequestedConfiguration(pluginKey: string) {
    if (requestedConfiguration === pluginKey) {
      const nextParams = new URLSearchParams(searchParams.toString());
      nextParams.delete('configure');
      router.replace(`${pathname}?${nextParams.toString()}#${pluginKey}`, { scroll: false });
    }
  }

  function changePluginConfig(pluginKey: ConfigurablePluginKey, open: boolean) {
    setConfigPluginKey(open ? pluginKey : null);
    if (!open) closeRequestedConfiguration(pluginKey);
  }

  return <div className="w-full space-y-6">
    <SectionHeader
      title={scope === 'platform' ? '平台插件市场' : '插件'}
      description={scope === 'platform'
        ? '统一展示平台提供的内置插件；各工作空间可按需添加。'
        : '按需添加平台内置插件，并在当前工作空间维护插件配置与使用入口。'}
    />
    {marketLoading ? <div className="flex items-center justify-center rounded-xl border border-border bg-white py-16 text-sm text-muted-foreground"><Loader2 className="mr-2 h-5 w-5 animate-spin" />正在读取内置插件…</div> : null}
    {!marketLoading && loadError ? <div className={licenseError ? '' : 'rounded-xl border border-rose-200 bg-rose-50 px-6 py-10 text-center'}>
      {licenseError ? <LicenseFeatureNotice feature="插件市场" description="当前无法读取插件目录，请检查企业版授权。" /> : <p className="text-sm font-semibold text-rose-700">{getErrorMessage(loadError, '读取插件失败')}</p>}
      {!licenseError ? <Button className="mt-4" variant="secondary" onClick={() => void refetchPlugins()}>重新加载</Button> : null}
    </div> : null}
    {!marketLoading && !loadError ? <div className="grid gap-4 xl:grid-cols-2">
      {plugins.map((plugin) => {
        const meta = PLUGIN_META[plugin.pluginKey as keyof typeof PLUGIN_META];
        const Icon = meta?.icon ?? Boxes;
        const busy = busyKey === plugin.pluginKey;
        return <article id={plugin.pluginKey} key={plugin.pluginKey} className="rounded-xl border border-border bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-foreground">{plugin.name}</h3>
                  <span className="text-[11px] text-muted-foreground">v{plugin.version}</span>
                  {plugin.pluginKey === 'job-difference-comparison' && paidPluginEnabled === false ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">企业版功能</span> : null}
                  {scope === 'workspace' && plugin.installedVersion && plugin.installedVersion !== plugin.version
                    ? <span className="text-[11px] font-semibold text-amber-700">已装 v{plugin.installedVersion}</span>
                    : null}
                </div>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{plugin.description}</p>
              </div>
            </div>
            {scope === 'platform'
              ? <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-blue-700">平台内置</span>
              : <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${plugin.installed ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{plugin.installed ? '已添加' : '未添加'}</span>}
          </div>
          {scope === 'workspace' && plugin.configurationHint ? <div className="mt-4 rounded-lg border border-border bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">{plugin.configurationHint}</div> : null}
          {scope === 'workspace' && plugin.installed && plugin.pluginKey === 'flink-sql-lineage' ? <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={!canRebuildLineage || rebuildLineage.isPending} title={canRebuildLineage ? '重新提取当前工作空间已标记作业的表关系' : '需要 flink-job:update 权限'} onClick={() => void handleRebuildLineage()}>
              {rebuildLineage.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              {rebuildLineage.isPending ? '正在生成…' : '生成'}
            </Button>
            <Button variant="secondary" onClick={() => setStartupOrderOpen(true)}><ListOrdered className="h-4 w-4" />作业血缘</Button>
            <Button variant="secondary" onClick={() => setLineageOpen(true)}><GitBranch className="h-4 w-4" />表血缘</Button>
            <SqlLineagePluginPanel open={lineageOpen} onOpenChange={setLineageOpen} />
            <JobStartupOrderModal open={startupOrderOpen} onOpenChange={setStartupOrderOpen} />
          </div> : null}
          {scope === 'workspace' ? <div className="mt-4 flex justify-end gap-2">
            {plugin.installed && plugin.pluginKey === 'streampark-migration' && canManageWorkspacePlugins ? <Button variant="secondary" onClick={() => changePluginConfig('streampark-migration', true)}><Settings2 className="h-4 w-4" />配置</Button> : null}
            {plugin.installed && plugin.pluginKey === 'streampark-migration' && canReadPlugins ? <Button variant="secondary" onClick={() => setStreamParkOpen(true)}><PlugZap className="h-4 w-4" />{canMigratePlugins ? meta?.actionLabel : '查看来源作业'}</Button> : null}
            {plugin.installed && plugin.pluginKey === 'rayflow-migration' && canReadJobs ? <Button variant="secondary" onClick={() => setRayFlowOpen(true)}><PlugZap className="h-4 w-4" />{canTransferJobs ? meta?.actionLabel : '查看来源作业'}</Button> : null}
            {plugin.installed && plugin.pluginKey === 'job-difference-comparison' && canManageWorkspacePlugins ? <Button variant="secondary" onClick={() => changePluginConfig('job-difference-comparison', true)}><Settings2 className="h-4 w-4" />配置</Button> : null}
            {plugin.installed && plugin.pluginKey === 'rayflow-migration' && canManageWorkspacePlugins ? <Button variant="secondary" onClick={() => changePluginConfig('rayflow-migration', true)}><Settings2 className="h-4 w-4" />配置</Button> : null}
            {plugin.installed && plugin.pluginKey !== 'streampark-migration' && plugin.pluginKey !== 'rayflow-migration' && meta?.actionLabel && plugin.entryPath ? <Button asChild variant="secondary"><Link href={plugin.entryPath}><PlugZap className="h-4 w-4" />{meta.actionLabel}</Link></Button> : null}
            {!canManageWorkspacePlugins ? <span className="self-center text-xs text-muted-foreground">插件配置与安装由工作空间管理员维护</span> : null}
            {canManageWorkspacePlugins && plugin.installed ? <Button variant="ghost" className="text-rose-600" disabled={busy} onClick={() => setPendingUninstall(plugin)}><Trash2 className="h-4 w-4" />移除</Button> : null}
            {canManageWorkspacePlugins && !plugin.installed ? <Button disabled={busy || (plugin.pluginKey === 'job-difference-comparison' && paidPluginEnabled === false)} onClick={() => void install(plugin)}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}{plugin.pluginKey === 'job-difference-comparison' && paidPluginEnabled === false ? '需要企业版授权' : '添加到工作空间'}</Button> : null}
          </div> : null}
        </article>;
      })}
    </div> : null}
    {scope === 'workspace' ? <StreamParkMigrationModal open={streamParkOpen} onOpenChange={setStreamParkOpen} workspaceKey={selectedTenantSlug} canMigrate={canMigratePlugins} /> : null}
    {scope === 'workspace' && rayFlowOpen ? <RayFlowMigrationModal key={selectedTenantSlug ?? 'default'} open={rayFlowOpen} onOpenChange={setRayFlowOpen} canMigrate={canTransferJobs} canConfigure={canManageWorkspacePlugins} onConfigure={() => { setRayFlowOpen(false); changePluginConfig('rayflow-migration', true); }} /> : null}
    {scope === 'workspace' ? <StreamParkMigrationConfigModal open={configPluginKey === 'streampark-migration'} onOpenChange={(nextOpen) => changePluginConfig('streampark-migration', nextOpen)} workspaceKey={selectedTenantSlug} /> : null}
    {scope === 'workspace' ? <JobDifferenceComparisonConfigModal migration={configPluginKey === 'rayflow-migration'} open={configPluginKey === 'job-difference-comparison' || configPluginKey === 'rayflow-migration'} onOpenChange={(nextOpen) => changePluginConfig(configPluginKey === 'rayflow-migration' ? 'rayflow-migration' : 'job-difference-comparison', nextOpen)} workspaceKey={selectedTenantSlug} /> : null}
    <ConfirmModal
      open={Boolean(pendingUninstall)}
      title="移除插件"
      confirmLabel="确认移除"
      description={`确定从当前工作空间移除“${pendingUninstall?.name ?? ''}”吗？已保存的插件配置会保留，重新添加后可继续使用。`}
      tone="danger"
      loading={Boolean(pendingUninstall?.pluginKey && busyKey === pendingUninstall.pluginKey)}
      onClose={() => setPendingUninstall(null)}
      onConfirm={() => pendingUninstall ? uninstall(pendingUninstall) : Promise.resolve()}
    />
  </div>;
}
