'use client';

import { useState } from 'react';
import { Settings } from 'lucide-react';
import { useUIStore } from '@/stores/ui-store';
import { settingsTabs, type SettingsTabKey } from './config';
import {
  AlertChannels,
  Catalogs,
  Clusters,
  DefaultSettings,
  Permissions,
  SettingsShell,
  Users,
} from './components';
import { useClusterSettings } from './hooks';

export function SettingsModal() {
  const open = useUIStore((state) => state.settingsOpen);
  const onOpenChange = useUIStore((state) => state.setSettingsOpen);
  const [activeTab, setActiveTab] = useState<SettingsTabKey>('defaults');
  const clusterSettings = useClusterSettings(open);

  if (!open) return null;

  return (
    <SettingsShell
      open={open}
      onOpenChange={onOpenChange}
      title="系统设置"
      headerIcon={<Settings className="h-4 w-4 text-primary" />}
      headerIconWrapperClassName="bg-primary/10"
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
  );
}
