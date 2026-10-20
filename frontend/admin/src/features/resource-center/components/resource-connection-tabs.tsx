import type { ReactNode } from 'react';
import { Cable, Database, Network, Package, RadioTower, Server, Waypoints, Braces } from 'lucide-react';
import type { ConnectionTab } from '@/features/resource-center/lib/resource-center-forms';
import { cn } from '@/lib/utils';

export const resourceTabs: Array<{ icon: typeof Database; key: ConnectionTab; label: string }> = [
  { key: 'flink', label: 'Flink 运行时', icon: Waypoints },
  { key: 'flink-jars', label: 'Flink JAR', icon: Package },
  { key: 'flink-udfs', label: 'Flink UDF', icon: Braces },
  { key: 'fluss', label: 'Fluss 集群', icon: Network },
  { key: 'paimon', label: 'Paimon 湖', icon: Database },
  { key: 'starrocks', label: 'StarRocks 仓', icon: Server },
  { key: 'debezium', label: 'Debezium CDC', icon: Cable },
  { key: 'kafka', label: 'Kafka 集群', icon: RadioTower },
  { key: 'servers', label: '服务器', icon: Server },
];

export function ResourceConnectionTabs({
  activeTab,
  children,
  onTabChange,
}: {
  activeTab: ConnectionTab;
  children: ReactNode;
  onTabChange: (tab: ConnectionTab) => void;
}) {
  return (
    <div className="flex flex-1 flex-col border border-border/50 bg-white px-6 py-5 lg:px-8">
      <div className="flex shrink-0 gap-2 overflow-x-auto border-b border-border-subtle pt-1 px-1 pb-3">
        {resourceTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onTabChange(tab.key)}
              className={cn(
                'inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-sm font-bold transition-colors',
                active ? 'bg-primary/10 text-primary ring-1 ring-primary/20' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900',
              )}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 pt-5">{children}</div>
    </div>
  );
}
