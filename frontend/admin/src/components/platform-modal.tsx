'use client';

import { useState } from 'react';
import { Building2, ShieldCheck } from 'lucide-react';
import { PlatformPanel } from '@/components/platform-panel';
import { useUIStore } from '@/lib/store';
import { SettingsShellModal, type SettingsShellTab } from '@/components/settings-shell-modal';

type PlatformTabKey = 'tenants';

const platformTabs: Array<SettingsShellTab<PlatformTabKey>> = [
  {
    key: 'tenants',
    label: '组织管理',
    description: '组织开通、状态维护与租户生命周期管理',
    group: '资源',
    icon: Building2,
  },
];

export function PlatformModal() {
  const { platformOpen: open, setPlatformOpen: onOpenChange } = useUIStore();
  const [activeTab, setActiveTab] = useState<PlatformTabKey>('tenants');

  return (
    <SettingsShellModal
      open={open}
      onOpenChange={onOpenChange}
      title="平台设置"
      headerIcon={<ShieldCheck className="h-4.5 w-4.5 text-amber-600" />}
      headerIconWrapperClassName="bg-amber-50"
      activeTab={activeTab}
      onActiveTabChange={setActiveTab}
      tabs={platformTabs}
    >
      {activeTab === 'tenants' && <PlatformPanel />}
    </SettingsShellModal>
  );
}
