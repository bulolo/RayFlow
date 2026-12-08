'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, DatabaseZap, FolderTree, Info } from 'lucide-react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button, Modal } from '@/components/ui';
import { useTenantStore } from '@/stores/tenant-store';
import type { ConnectionTab } from '@/features/resource-center/lib/resource-center-forms';
import { ResourceConnectionTabs, resourceTabs } from '@/features/resource-center/components/resource-connection-tabs';
import { FlinkMetricsGuide } from '@/features/resource-center/components/flink-metrics-guide';
import { hasWorkspacePermission, useWorkspacePermissions } from '@/shared/auth/workspace-permissions';

function ResourcePanelLoading() {
  return <div className="h-80 animate-pulse rounded-xl border border-border bg-white" aria-label="资源面板加载中" />;
}

const FlinkJarResourcesPanel = dynamic(
  () => import('@/features/resource-center/panels/flink-jar-resources-panel').then((module) => module.FlinkJarResourcesPanel),
  { loading: ResourcePanelLoading },
);
const VersionSupportPanel = dynamic(
  () => import('@/features/resource-center/panels/version-support-panel').then((module) => module.VersionSupportPanel),
  { loading: ResourcePanelLoading },
);
const FlinkRuntimePanel = dynamic(
  () => import('@/features/resource-center/panels/flink-runtime-panel').then((module) => module.FlinkRuntimePanel),
  { loading: ResourcePanelLoading },
);
const FlussConnectionsPanel = dynamic(
  () => import('@/features/resource-center/panels/fluss-connections-panel').then((module) => module.FlussConnectionsPanel),
  { loading: ResourcePanelLoading },
);
const KafkaConnectionsPanel = dynamic(
  () => import('@/features/resource-center/panels/kafka-connections-panel').then((module) => module.KafkaConnectionsPanel),
  { loading: ResourcePanelLoading },
);
const WorkspaceObjectStoragePanel = dynamic(
  () => import('@/features/resource-center/panels/workspace-object-storage-panel').then((module) => module.WorkspaceObjectStoragePanel),
  { loading: ResourcePanelLoading },
);
const PaimonConnectionsPanel = dynamic(
  () => import('@/features/resource-center/panels/paimon-connections-panel').then((module) => module.PaimonConnectionsPanel),
  { loading: ResourcePanelLoading },
);
const DataSourcesPanel = dynamic(
  () => import('@/features/resource-center/panels/data-sources-panel').then((module) => module.DataSourcesPanel),
  { loading: ResourcePanelLoading },
);
const DebeziumConnectorsPanel = dynamic(
  () => import('@/features/resource-center/panels/debezium-connectors-panel').then((module) => module.DebeziumConnectorsPanel),
  { loading: ResourcePanelLoading },
);
const ServerConnectionsPanel = dynamic(
  () => import('@/features/resource-center/panels/server-connections-panel').then((module) => module.ServerConnectionsPanel),
  { loading: ResourcePanelLoading },
);

const DEFAULT_TAB: ConnectionTab = 'flink';
const TAB_PARAM = 'tab';
const FILES_TAB = 'object-storage';
const connectionTabKeys = new Set<ConnectionTab>(resourceTabs.map((tab) => tab.key));

function toConnectionTab(value: string | null): ConnectionTab {
  if (value === 'starrocks') return 'data-sources';
  return value && connectionTabKeys.has(value as ConnectionTab) ? (value as ConnectionTab) : DEFAULT_TAB;
}

export function ResourceCenterPage() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tenantSlug = useTenantStore((state) => state.selectedTenantSlug);
  const permissions = useWorkspacePermissions();
  const [versionSupportOpen, setVersionSupportOpen] = useState(() => searchParams.get(TAB_PARAM) === 'version-support');
  const fileViewActive = searchParams.get(TAB_PARAM) === FILES_TAB;
  const metricsGuideActive = searchParams.get('view') === 'flink-metrics-guide';
  const requestedTab = searchParams.get(TAB_PARAM);
  const defaultDataSources = !requestedTab && !hasWorkspacePermission(permissions.data, 'flink-runtime:read')
    && (hasWorkspacePermission(permissions.data, 'data-source:read') || hasWorkspacePermission(permissions.data, 'starrocks:read'));
  const activeConnectionTab = defaultDataSources ? 'data-sources' : toConnectionTab(requestedTab);

  useEffect(() => {
    if (requestedTab !== 'starrocks') return;
    const params = new URLSearchParams(searchParams.toString());
    params.set(TAB_PARAM, 'data-sources');
    params.set('type', 'STARROCKS');
    router.replace(`${pathname}?${params}`, { scroll: false });
  }, [pathname, requestedTab, router, searchParams]);

  function setActiveConnectionTab(tab: ConnectionTab) {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set(TAB_PARAM, tab);
    nextParams.delete('view');
    if (tab !== 'debezium') nextParams.delete('jobId');
    if (tab !== 'data-sources') {
      nextParams.delete('connectionId');
      nextParams.delete('type');
    }

    const nextQuery = nextParams.toString();
    router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname, { scroll: false });
  }

  function changeVersionSupportOpen(open: boolean) {
    setVersionSupportOpen(open);
    if (!open && searchParams.get(TAB_PARAM) === 'version-support') {
      setActiveConnectionTab(DEFAULT_TAB);
    }
  }

  function openWorkspaceFiles() {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set(TAB_PARAM, FILES_TAB);
    nextParams.delete('jobId');
    nextParams.delete('connectionId');
    nextParams.delete('type');
    router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
  }

  function changeMetricsGuideOpen(open: boolean) {
    if (open || !metricsGuideActive) return;
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete('view');
    router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
  }

  function backToResources() {
    setActiveConnectionTab(activeConnectionTab);
  }

  return (
    <main className="flex min-h-[calc(100vh-4rem)] flex-col px-6 py-5 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="mb-4 shrink-0 flex flex-col gap-3 border-b border-border pb-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-primary shadow-sm">
              <DatabaseZap className="h-4 w-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">资源中心</h1>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">统一维护连接资源、运行时和作业依赖，并在连接之上管理 Catalog、Topic、库表、Schema 和数据预览。</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => setVersionSupportOpen(true)} aria-haspopup="dialog">
            <Info className="h-4 w-4" />版本支持说明
          </Button>
          <Button size="sm" variant={fileViewActive ? 'primary' : 'secondary'} onClick={fileViewActive ? backToResources : openWorkspaceFiles}>
            {fileViewActive ? <ArrowLeft className="h-4 w-4" /> : <FolderTree className="h-4 w-4" />}
            {fileViewActive ? '返回资源管理' : '工作空间文件'}
          </Button>
        </div>
      </div>

      {fileViewActive ? (
        <div key={tenantSlug} className="flex-1">
          <WorkspaceObjectStoragePanel />
        </div>
      ) : (
        <ResourceConnectionTabs key={tenantSlug} activeTab={activeConnectionTab} onTabChange={setActiveConnectionTab}>
          {activeConnectionTab === 'paimon' ? (
            <PaimonConnectionsPanel />
          ) : null}
          {activeConnectionTab === 'fluss' ? (
            <FlussConnectionsPanel />
          ) : null}
          {activeConnectionTab === 'kafka' ? (
            <KafkaConnectionsPanel />
          ) : null}
          {activeConnectionTab === 'data-sources' ? (
            <DataSourcesPanel />
          ) : null}
          {activeConnectionTab === 'debezium' ? (
            <DebeziumConnectorsPanel />
          ) : null}
          {activeConnectionTab === 'flink' ? (
            <FlinkRuntimePanel />
          ) : null}
          {activeConnectionTab === 'flink-jars' ? (
            <FlinkJarResourcesPanel />
          ) : null}
          {activeConnectionTab === 'servers' ? (
            <ServerConnectionsPanel />
          ) : null}
        </ResourceConnectionTabs>
      )}
      <Modal
        open={metricsGuideActive}
        onOpenChange={changeMetricsGuideOpen}
        title="Flink 指标监控配置指南"
        description="Prometheus 与 Grafana · Kubernetes Session 和 Application"
        placement="right"
        size="wide"
        showFooter={false}
      >
        <FlinkMetricsGuide />
      </Modal>
      <Modal
        open={versionSupportOpen}
        onOpenChange={changeVersionSupportOpen}
        title="版本支持说明"
        placement="right"
        size="wide"
        showFooter={false}
      >
        <VersionSupportPanel embedded onNavigate={() => setVersionSupportOpen(false)} />
      </Modal>
    </main>
  );
}
