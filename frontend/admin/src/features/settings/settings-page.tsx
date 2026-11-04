'use client';

import { Settings2, ShieldCheck, Users as UsersIcon } from 'lucide-react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { settingsTabs, type SettingsTabKey } from './config';
import { SettingsShell } from '@/components/layout/settings-shell';
import { useWorkspacePermissions, hasWorkspacePermission } from '@/shared/auth/workspace-permissions';

function SettingsPanelLoading() {
  return <div className="h-48 animate-pulse rounded-xl bg-slate-100" aria-label="配置面板加载中" />;
}

const AlertChannels = dynamic(() => import('./components/alert-channels').then((module) => module.AlertChannels), { loading: SettingsPanelLoading });
const DefaultSettings = dynamic(() => import('./components/defaults').then((module) => module.DefaultSettings), { loading: SettingsPanelLoading });
const ImageRegistry = dynamic(() => import('./components/image-registry').then((module) => module.ImageRegistry), { loading: SettingsPanelLoading });
const ModelProviders = dynamic(() => import('./components/model-providers').then((module) => module.ModelProviders), { loading: SettingsPanelLoading });
const Permissions = dynamic(() => import('./components/permissions').then((module) => module.Permissions), { loading: SettingsPanelLoading });
const OpenApiSettings = dynamic(() => import('./components/open-api').then((module) => module.OpenApiSettings), { loading: SettingsPanelLoading });
const Users = dynamic(() => import('./components/users').then((module) => module.Users), { loading: SettingsPanelLoading });
const BuiltinPlugins = dynamic(() => import('@/features/plugins').then((module) => module.BuiltinPlugins), { loading: SettingsPanelLoading });
const AuditLogSettings = dynamic(() => import('./components/audit-log-settings').then((module) => module.AuditLogSettings), { loading: SettingsPanelLoading });

const DEFAULT_TAB: SettingsTabKey = 'defaults';
const TAB_PARAM = 'tab';
const settingsTabKeys = new Set<SettingsTabKey>(settingsTabs.map((tab) => tab.key));
type AccessTab = 'members' | 'roles';

function toSettingsTab(value: string | null): SettingsTabKey {
  if (value === 'users' || value === 'permissions') return 'access';
  return value && settingsTabKeys.has(value as SettingsTabKey) ? (value as SettingsTabKey) : DEFAULT_TAB;
}

export function SettingsPage() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const workspacePermissions = useWorkspacePermissions();
  const activeTab = toSettingsTab(searchParams.get(TAB_PARAM));
  const allowedTabs = settingsTabs.filter((tab) => {
    const key = ({
      alerts: 'alert:read', access: 'member:read', defaults: 'defaults:read',
      'image-registry': 'image-registry:read', 'model-providers': 'model-provider:read',
      'open-api': 'open-api:read', plugins: 'plugin:read', 'audit-logs': 'audit-log:read',
    } as const)[tab.key];
    if (tab.key === 'access') return hasWorkspacePermission(workspacePermissions.data, 'member:read')
      || hasWorkspacePermission(workspacePermissions.data, 'permission:read');
    return hasWorkspacePermission(workspacePermissions.data, key);
  });
  const resolvedTab = allowedTabs.some((tab) => tab.key === activeTab) ? activeTab : allowedTabs[0]?.key ?? activeTab;
  const legacyAccessTab = searchParams.get(TAB_PARAM);
  const hasMemberRead = hasWorkspacePermission(workspacePermissions.data, 'member:read');
  const hasPermissionRead = hasWorkspacePermission(workspacePermissions.data, 'permission:read');
  const requestedAccessTab: AccessTab = searchParams.get('accessTab') === 'roles' || legacyAccessTab === 'permissions' ? 'roles' : 'members';
  const accessTab: AccessTab = requestedAccessTab === 'roles' && hasPermissionRead || !hasMemberRead ? 'roles' : 'members';

  function setActiveTab(tab: SettingsTabKey) {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set(TAB_PARAM, tab);
    if (tab !== 'access') nextParams.delete('accessTab');
    router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
  }

  function setAccessTab(tab: AccessTab) {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set(TAB_PARAM, 'access');
    nextParams.set('accessTab', tab);
    router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
  }

  return (
    <main className="flex h-[calc(100vh-4rem)] min-h-0 flex-col overflow-hidden px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="mb-4 shrink-0 flex flex-col gap-2 border-b border-border pb-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-primary shadow-sm">
              <Settings2 className="h-4 w-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">配置中心</h1>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">
            统一维护工作空间配置、通知能力、操作审计与账号权限。
          </p>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        <SettingsShell
          mode="page"
          activeTab={resolvedTab}
          onActiveTabChange={setActiveTab}
          tabs={allowedTabs}
        >
          {resolvedTab === 'alerts' && <AlertChannels />}
          {resolvedTab === 'access' && (
            <section className="space-y-5">
              <div className="flex justify-start border-b border-border-subtle pb-3">
                <div className="inline-flex w-fit rounded-lg border border-border bg-slate-50 p-1" aria-label="用户与权限视图">
                    {hasWorkspacePermission(workspacePermissions.data, 'member:read') && <button type="button" aria-pressed={accessTab === 'members'} onClick={() => setAccessTab('members')} className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition ${accessTab === 'members' ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
                      <UsersIcon className="h-4 w-4" />成员
                    </button>}
                    {hasWorkspacePermission(workspacePermissions.data, 'permission:read') && <button type="button" aria-pressed={accessTab === 'roles'} onClick={() => setAccessTab('roles')} className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold transition ${accessTab === 'roles' ? 'bg-white text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>
                      <ShieldCheck className="h-4 w-4" />角色权限
                    </button>}
                </div>
              </div>
              {accessTab === 'members' && hasMemberRead && <Users />}
              {accessTab === 'roles' && hasPermissionRead && <Permissions />}
            </section>
          )}
          {resolvedTab === 'defaults' && <DefaultSettings />}
          {resolvedTab === 'image-registry' && <ImageRegistry />}
          {resolvedTab === 'model-providers' && <ModelProviders />}
          {resolvedTab === 'open-api' && <OpenApiSettings />}
          {resolvedTab === 'plugins' && <BuiltinPlugins scope="workspace" />}
          {resolvedTab === 'audit-logs' && <AuditLogSettings />}
        </SettingsShell>
      </div>
    </main>
  );
}
