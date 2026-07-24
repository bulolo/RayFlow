'use client';

import { useEffect, useRef } from 'react';

type AutoCheckableConnection = {
  connectionStatus?: string | null;
  id?: number | null;
  status?: string | null;
};

type AutoCheckUntestedOptions<T extends AutoCheckableConnection> = {
  enabled?: boolean;
  items: T[];
  onCheck: (item: T) => Promise<unknown>;
  onRefetch: () => Promise<unknown>;
};

export function useAutoCheckUntestedConnections<T extends AutoCheckableConnection>({
  enabled = true,
  items,
  onCheck,
  onRefetch,
}: AutoCheckUntestedOptions<T>) {
  const checkedIdsRef = useRef(new Set<number>());
  const runningRef = useRef(false);

  useEffect(() => {
    if (!enabled || runningRef.current) return;

    const untestedItems = items.filter((item) => {
      if (!item.id || (item.connectionStatus ?? item.status) !== 'UNTESTED') return false;
      return !checkedIdsRef.current.has(item.id);
    });
    if (untestedItems.length === 0) return;

    let cancelled = false;
    runningRef.current = true;

    async function checkPendingItems() {
      let shouldRefetch = false;
      try {
        for (const item of untestedItems) {
          if (cancelled || !item.id) break;
          checkedIdsRef.current.add(item.id);
          try {
            await onCheck(item);
          } catch {
            // Automatic checks are background maintenance; manual checks still surface errors.
          } finally {
            shouldRefetch = true;
          }
        }
        if (!cancelled && shouldRefetch) {
          await onRefetch();
        }
      } finally {
        runningRef.current = false;
      }
    }

    void checkPendingItems();

    return () => {
      cancelled = true;
    };
  }, [enabled, items, onCheck, onRefetch]);
}
