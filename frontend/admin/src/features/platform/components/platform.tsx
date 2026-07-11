'use client';

import { useState } from 'react';
import { Building2, FileCode2, Info, Server, ShieldCheck } from 'lucide-react';
import { PlatformJobTemplates } from './platform-job-templates';
import { PlatformRuntimes } from './platform-runtimes';
import { PlatformSystemInfo } from './platform-system-info';
import { Tenants } from './tenants';
import { useUIStore } from '@/stores/ui-store';
import { SettingsShell, type SettingsTab } from '@/components/layout/settings-shell';

type PlatformTabKey = 'system' | 'tenants' | 'clusters' | 'jobTemplates';

const platformTabs: Array<SettingsTab<PlatformTabKey>> = [
  {
    key: 'system',
    label: '系统信息',
    description: '版本、健康状态与运行环境',
    group: '系统',
    icon: Info,
  },
  {
    key: 'tenants',
    label: '工作空间',
    description: '工作空间开通、状态维护与成员入口管理',
    group: '资源',
    icon: Building2,
  },
  {
    key: 'clusters',
    label: '内置 Flink 运行时',
    description: '平台共享 Flink 运行时查看与连通性巡检',
    group: '资源',
    icon: Server,
  },
  {
    key: 'jobTemplates',
    label: '作业模板',
    description: '新建 Flink 作业时可套用的分类模板',
    group: '资源',
    icon: FileCode2,
  },
];

export function Platform() {
  const open = useUIStore((state) => state.platformOpen);
  const onOpenChange = useUIStore((state) => state.setPlatformOpen);
  const [activeTab, setActiveTab] = useState<PlatformTabKey>('system');

  return (
    <SettingsShell
      open={open}
      onOpenChange={onOpenChange}
      title="平台设置"
      headerIcon={<ShieldCheck className="h-4.5 w-4.5 text-amber-600" />}
      headerIconWrapperClassName="bg-amber-50"
      activeTab={activeTab}
      onActiveTabChange={setActiveTab}
      tabs={platformTabs}
    >
      {activeTab === 'system' && <PlatformSystemInfo />}
      {activeTab === 'tenants' && <Tenants />}
      {activeTab === 'clusters' && <PlatformRuntimes />}
      {activeTab === 'jobTemplates' && <PlatformJobTemplates />}
    </SettingsShell>
  );
}
