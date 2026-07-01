'use client';

import { useState } from 'react';
import { Database, Network } from 'lucide-react';
import { Fluss } from '@/features/settings/components/fluss';
import { Paimon } from '@/features/settings/components/paimon';
import { SectionHeader } from '@/features/settings/components/sections';
import { cn } from '@/lib/utils';

export function Catalogs() {
  const [activeCatalogTab, setActiveCatalogTab] = useState<'paimon' | 'fluss'>('paimon');

  return (
    <div className="w-full space-y-6">
      <SectionHeader
        description="统一管理租户级目录、存储路径与相关连通参数，属于基础资源，不放在主工作台侧边栏。"
        title="数据目录"
      />
      <div className="border-b border-border-subtle pb-3">
        <div className="inline-flex h-10 items-center justify-center rounded-lg border border-border-subtle bg-zinc-100/80 p-1 text-muted-foreground shadow-sm">
          <button
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-4 py-1.5 text-sm font-bold transition-colors',
              activeCatalogTab === 'paimon' ? 'bg-white text-primary shadow-sm' : 'hover:bg-white/70 hover:text-foreground',
            )}
            onClick={() => setActiveCatalogTab('paimon')}
            type="button"
          >
            <Database className="h-4 w-4" />
            Paimon 目录
          </button>
          <button
            className={cn(
              'inline-flex items-center gap-2 rounded-md px-4 py-1.5 text-sm font-bold transition-colors',
              activeCatalogTab === 'fluss' ? 'bg-white text-primary shadow-sm' : 'hover:bg-white/70 hover:text-foreground',
            )}
            onClick={() => setActiveCatalogTab('fluss')}
            type="button"
          >
            <Network className="h-4 w-4" />
            Fluss 目录
          </button>
        </div>
      </div>
      <div>{activeCatalogTab === 'paimon' ? <Paimon /> : <Fluss />}</div>
    </div>
  );
}
