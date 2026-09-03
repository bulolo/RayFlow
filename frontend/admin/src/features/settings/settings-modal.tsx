'use client';

import { useState } from 'react';
import { Settings } from 'lucide-react';
import { useUIStore } from '@/stores/ui-store';
import { settingsTabs, type SettingsTabKey } from './config';
import {
  AlertChannels,
  DefaultSettings,
  ImageRegistry,
  ModelProviders,
  Permissions,
  OpenApiSettings,
  SettingsShell,
  Users,
} from './components';
import { BuiltinPlugins } from '@/features/plugins';

export function SettingsModal() {
  const open = useUIStore((state) => state.settingsOpen);
  const onOpenChange = useUIStore((state) => state.setSettingsOpen);
  const [activeTab, setActiveTab] = useState<SettingsTabKey>('defaults');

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
      {activeTab === 'users' && <Users />}
      {activeTab === 'permissions' && <Permissions />}
      {activeTab === 'defaults' && <DefaultSettings />}
      {activeTab === 'image-registry' && <ImageRegistry />}
      {activeTab === 'model-providers' && <ModelProviders />}
      {activeTab === 'open-api' && <OpenApiSettings />}
      {activeTab === 'plugins' && <BuiltinPlugins scope="workspace" />}
    </SettingsShell>
  );
}
