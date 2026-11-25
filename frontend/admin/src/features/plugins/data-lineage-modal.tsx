'use client';

import { SqlLineagePluginPanel } from './sql-lineage-plugin-panel';

export function DataLineageModal({
  open,
  onOpenChange,
  initialJobId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialJobId?: number | null;
}) {
  return <SqlLineagePluginPanel
    key={initialJobId ?? 'all'}
    open={open}
    onOpenChange={onOpenChange}
    initialJobId={initialJobId}
    title="数据血缘"
  />;
}
