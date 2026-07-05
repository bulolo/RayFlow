'use client';

import { useState } from 'react';
import { DatabaseZap } from 'lucide-react';
import type { ConnectionTab } from '@/features/resource-center/lib/resource-center-forms';
import { ResourceConnectionTabs } from '@/features/resource-center/components/resource-connection-tabs';
import { FlinkJarResourcesPanel } from '@/features/resource-center/panels/flink-jar-resources-panel';
import { FlinkRuntimePanel } from '@/features/resource-center/panels/flink-runtime-panel';
import { FlussConnectionsPanel } from '@/features/resource-center/panels/fluss-connections-panel';
import { PaimonConnectionsPanel } from '@/features/resource-center/panels/paimon-connections-panel';
import { StarRocksConnectionsPanel } from '@/features/resource-center/panels/starrocks-connections-panel';

export function ResourceCenterPage() {
  const [activeConnectionTab, setActiveConnectionTab] = useState<ConnectionTab>('paimon');

  return (
    <main className="flex h-[calc(100vh-4rem)] min-h-0 flex-col overflow-hidden px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="mb-4 shrink-0 flex flex-col gap-3 border-b border-border pb-4 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-primary shadow-sm">
              <DatabaseZap className="h-4 w-4" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">资源中心</h1>
          </div>
          <p className="mt-1.5 text-sm text-muted-foreground">统一维护连接资源，并在连接之上管理与浏览 Catalog、Topic、库表、Schema 和数据预览。</p>
        </div>
      </div>

      <ResourceConnectionTabs activeTab={activeConnectionTab} onTabChange={setActiveConnectionTab}>
        {activeConnectionTab === 'paimon' ? (
          <PaimonConnectionsPanel />
        ) : null}
        {activeConnectionTab === 'fluss' ? (
          <FlussConnectionsPanel />
        ) : null}
        {activeConnectionTab === 'starrocks' ? (
          <StarRocksConnectionsPanel />
        ) : null}
        {activeConnectionTab === 'flink' ? (
          <FlinkRuntimePanel />
        ) : null}
        {activeConnectionTab === 'flink-jars' ? (
          <FlinkJarResourcesPanel />
        ) : null}
      </ResourceConnectionTabs>
    </main>
  );
}
