'use client';

import { DependencyManagerContent } from './flink-dependency-manager';

export function PlatformFlinkDependencies({ onOpenRuntimes }: { onOpenRuntimes?: () => void }) {
  return <section className="space-y-5">
    <div>
      <h3 className="text-lg font-semibold text-foreground">Flink 依赖管理</h3>
      <p className="mt-1 text-sm text-muted-foreground">按 Flink 版本维护依赖组件、组件版本和文件，查看准备与发布状态。</p>
    </div>
    <DependencyManagerContent onOpenRuntimes={onOpenRuntimes} />
  </section>;
}
