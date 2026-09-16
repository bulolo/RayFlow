'use client';

import { DependencyManagerContent } from '@/features/resource-center/components/flink-dependency-manager';

export function PlatformFlinkDependencies() {
  return <section className="space-y-2">
    <div>
      <h3 className="text-lg font-semibold text-foreground">Flink 依赖管理</h3>
      <p className="mt-1 text-sm text-muted-foreground">准备、校验并发布内置 Flink 的平台共享依赖。</p>
    </div>
    <DependencyManagerContent />
  </section>;
}
