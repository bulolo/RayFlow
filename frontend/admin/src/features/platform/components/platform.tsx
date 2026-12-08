'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import { Blocks, Building2, FileCode2, HardDrive, Info, Package, Paintbrush, Server, ShieldCheck } from 'lucide-react';
import { useUIStore } from '@/stores/ui-store';
import { SettingsShell, type SettingsTab } from '@/components/layout/settings-shell';

function PlatformPanelLoading() {
  return <div className="h-48 animate-pulse rounded-xl bg-slate-100" aria-label="平台配置加载中" />;
}

const PlatformGlobalConfig = dynamic(() => import('./platform-global-config').then((module) => module.PlatformGlobalConfig), { loading: PlatformPanelLoading });
const PlatformJobTemplates = dynamic(() => import('./platform-job-templates').then((module) => module.PlatformJobTemplates), { loading: PlatformPanelLoading });
const PlatformObjectStorage = dynamic(() => import('./platform-object-storage').then((module) => module.PlatformObjectStorage), { loading: PlatformPanelLoading });
const PlatformRuntimes = dynamic(() => import('./platform-runtimes').then((module) => module.PlatformRuntimes), { loading: PlatformPanelLoading });
const PlatformFlinkDependencies = dynamic(() => import('./platform-flink-dependencies').then((module) => module.PlatformFlinkDependencies), { loading: PlatformPanelLoading });
const PlatformSystemInfo = dynamic(() => import('./platform-system-info').then((module) => module.PlatformSystemInfo), { loading: PlatformPanelLoading });
const Tenants = dynamic(() => import('./tenants').then((module) => module.Tenants), { loading: PlatformPanelLoading });
const BuiltinPlugins = dynamic(() => import('@/features/plugins').then((module) => module.BuiltinPlugins), { loading: PlatformPanelLoading });

type PlatformTabKey = 'system' | 'settings' | 'tenants' | 'clusters' | 'flinkDependencies' | 'jobTemplates' | 'objectStorage' | 'plugins';

const platformTabs: Array<SettingsTab<PlatformTabKey>> = [
  {
    key: 'plugins',
    label: '插件市场',
    description: '查看平台提供的内置插件',
    group: '插件',
    icon: Blocks,
  },
  {
    key: 'system',
    label: '系统信息',
    description: '版本、健康状态与运行环境',
    group: '系统',
    icon: Info,
  },
  {
    key: 'settings',
    label: '全局配置',
    description: '品牌外观与平台展示',
    group: '系统',
    icon: Paintbrush,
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
    label: '内置运行时',
    description: '平台共享运行时查看与连通性巡检',
    group: '资源',
    icon: Server,
  },
  {
    key: 'flinkDependencies',
    label: '依赖管理',
    description: '按 Flink 版本维护组件、资源与发布清单',
    group: '资源',
    icon: Package,
  },
  {
    key: 'jobTemplates',
    label: '作业模板',
    description: '新建 Flink SQL、Flink UDF、DB SQL 或 Shell 作业时可套用',
    group: '资源',
    icon: FileCode2,
  },
  {
    key: 'objectStorage',
    label: '对象存储',
    description: '内置 RustFS Bucket 浏览与清理',
    group: '资源',
    icon: HardDrive,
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
      {activeTab === 'settings' && <PlatformGlobalConfig />}
      {activeTab === 'tenants' && <Tenants />}
      {activeTab === 'clusters' && <PlatformRuntimes />}
      {activeTab === 'flinkDependencies' && <PlatformFlinkDependencies onOpenRuntimes={() => setActiveTab('clusters')} />}
      {activeTab === 'jobTemplates' && <PlatformJobTemplates />}
      {activeTab === 'objectStorage' && <PlatformObjectStorage />}
      {activeTab === 'plugins' && <BuiltinPlugins scope="platform" />}
    </SettingsShell>
  );
}
