'use client';

import { useState } from 'react';
import { Settings2 } from 'lucide-react';
import { settingsTabs, type SettingsTabKey } from '@/features/settings/config';
import { AlertChannels } from '@/features/settings/components/alert-channels';
import { Catalogs } from '@/features/settings/components/catalogs';
import { Clusters } from '@/features/settings/components/clusters';
import { DefaultSettings } from '@/features/settings/components/defaults';
import { Permissions } from '@/features/settings/components/permissions';
import { SettingsShell } from '@/features/settings/components/shell';
import { Users } from '@/features/settings/components/users';
import { useClusterSettings } from '@/features/settings/hooks/use-cluster-settings';

export function SettingsPage() {
  const [activeTab, setActiveTab] = useState<SettingsTabKey>('defaults');
  const clusterSettings = useClusterSettings(true);

  return (
    <main className="min-h-0 overflow-y-auto px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="mb-6 flex flex-col gap-2 border-b border-border pb-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-primary shadow-sm">
              <Settings2 className="h-4 w-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">配置中心</h1>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">
            统一维护系统级配置、基础资源、通知能力与租户内账号权限，页面结构对齐任务调度。
          </p>
        </div>
      </div>

      <div className="min-h-[calc(100vh-10.5rem)]">
        <SettingsShell
          mode="page"
          activeTab={activeTab}
          onActiveTabChange={setActiveTab}
          tabs={settingsTabs}
        >
          {activeTab === 'alerts' && <AlertChannels />}
          {activeTab === 'catalogs' && <Catalogs />}
          {activeTab === 'clusters' && (
            <Clusters
              clusters={clusterSettings.clusters.data?.list ?? []}
              createError={clusterSettings.createCluster.error}
              creating={clusterSettings.createCluster.isPending}
              form={clusterSettings.form}
              onFormChange={clusterSettings.setForm}
              onSubmit={clusterSettings.handleCreateCluster}
              refetchClusters={clusterSettings.refetchClusters}
            />
          )}
          {activeTab === 'users' && <Users />}
          {activeTab === 'permissions' && <Permissions />}
          {activeTab === 'defaults' && <DefaultSettings />}
        </SettingsShell>
      </div>
    </main>
  );
}
