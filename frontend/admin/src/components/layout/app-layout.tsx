'use client';

import { Header } from './header';
import { usePathname } from 'next/navigation';
import { useWorkspacePermissions, canAccessAnyWorkspaceModule, canAccessWorkspaceModule } from '@/shared/auth/workspace-permissions';

interface AppLayoutProps {
  children: React.ReactNode;
}

export function AppLayout({ children }: AppLayoutProps) {
  const pathname = usePathname();
  const permissions = useWorkspacePermissions();
  const permitted = pathname === '/'
    ? canAccessWorkspaceModule(permissions.data, 'overview')
    : pathname.startsWith('/development')
      ? canAccessAnyWorkspaceModule(permissions.data, ['flink-job', 'starrocks-sql-job', 'shell-job'])
      : pathname.startsWith('/scheduler')
        ? canAccessWorkspaceModule(permissions.data, 'scheduler')
        : pathname.startsWith('/resource-center')
          ? canAccessAnyWorkspaceModule(permissions.data, ['flink-runtime', 'jar-resource', 'server', 'paimon', 'data-source', 'starrocks', 'kafka', 'fluss', 'debezium', 'object-storage'])
          : pathname.startsWith('/config-center')
            ? canAccessAnyWorkspaceModule(permissions.data, ['member', 'permission', 'defaults', 'image-registry', 'model-provider', 'alert', 'plugin', 'open-api'])
            : true;
  return (
    <div className="min-h-screen bg-background">
      <Header />
      <div className="pt-16">
        {permissions.isPending ? (
          <div className="px-8 py-16 text-center text-sm text-muted-foreground">正在检查工作空间权限…</div>
        ) : permitted ? children : (
          <div role="alert" className="mx-auto mt-12 max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
            当前工作空间角色没有访问此栏目所需的权限，请联系管理员调整角色权限。
          </div>
        )}
      </div>
    </div>
  );
}
