'use client';

import { type MouseEvent as ReactMouseEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Columns3, Database, DatabaseZap, Eye, FileClock, FileText, Layers3, MoreHorizontal, Play, RefreshCw, Search, Table2, X } from 'lucide-react';
import {
  type StarRocksConnectionResponse,
  useExecuteStarRocksQuery,
  useGetStarRocksObjectDefinition,
  useGetStarRocksObjectSchema,
  useListStarRocksCatalogs,
  useListStarRocksDatabases,
  useListStarRocksObjectPartitions,
  useListStarRocksObjects,
  usePreviewStarRocksObject,
  listStarRocksDatabases,
  listStarRocksObjects,
} from '@/shared/api';
import { Button, Tooltip } from '@/components/ui';
import { ObjectTable, SimpleTable } from '@/features/resource-center/components/resource-data-table';
import { StarRocksSqlCommandPanel } from '@/features/resource-center/components/starrocks-operation-ui';
import { StarRocksObjectOperationsPanel } from '@/features/resource-center/components/starrocks-object-operations';
import { buildStarRocksExternalTableRefreshSql, buildStarRocksMaterializedViewCancelSql, buildStarRocksMaterializedViewDropSql, buildStarRocksMaterializedViewRefreshSql, buildStarRocksMaterializedViewStatusSql, buildStarRocksQuickCommands, buildStarRocksRefreshHistorySql, buildStarRocksRefreshTaskNameSql, extractStarRocksTaskNames, formatStarRocksBrowserError, formatStarRocksColumnExtra, isStarRocksPaimonCatalog, matchesStarRocksTreeKeyword, objectTypeLabel, quoteSqlIdentifier, sortStarRocksPartitionRows } from '@/features/resource-center/lib/starrocks-browser-utils';
import { getErrorMessage } from '@/lib/error-message';
import { cn } from '@/lib/utils';
import { StarRocksDefinitionPanel, StarRocksRefreshHistoryPanel } from '@/features/resource-center/components/starrocks-object-detail-panels';
import { toast } from '@/lib/toast';
import { hasWorkspacePermission, useWorkspacePermissions } from '@/shared/auth/workspace-permissions';

const STARROCKS_PREVIEW_LIMIT = 100;
const starRocksMvStatusKey = (databaseName: string, objectName: string) => `${databaseName}.${objectName}`;

function StarRocksCompactTabButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-bold transition ${
        active ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-800'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

export function StarRocksBrowserSection({
  connection,
  mode: requestedMode,
  onModeChange,
}: {
  connection?: StarRocksConnectionResponse;
  mode: 'browser' | 'sql';
  onModeChange: (mode: 'browser' | 'sql') => void;
}) {
  const connectionId = connection?.id ?? 0;
  const permissions = useWorkspacePermissions();
  const canQuery = hasWorkspacePermission(permissions.data, 'starrocks:query');
  const canExecute = hasWorkspacePermission(permissions.data, 'starrocks:execute');
  const canUseSql = canQuery || canExecute;
  const mode = canUseSql ? requestedMode : 'browser';
  const [selectedCatalog, setSelectedCatalog] = useState<string | null>(null);
  const [selectedDatabase, setSelectedDatabase] = useState<string | null>(null);
  const [selectedObject, setSelectedObject] = useState('');
  const [openObjectMenu, setOpenObjectMenu] = useState('');
  const [mvActiveStatuses, setMvActiveStatuses] = useState<Record<string, boolean | null>>({});
  const mvStatusRequestId = useRef(0);
  const [quickObjectAction, setQuickObjectAction] = useState<{ action: 'truncate' | 'drop'; objectName: string } | null>(null);
  const [treeKeyword, setTreeKeyword] = useState('');
  const [remoteSearchState, setRemoteSearchState] = useState<{ keyword: string; objects: Array<{ catalogName: string; databaseName: string; objectName: string; objectType?: string | null }>; searching: boolean } | null>(null);
  const [treeWidth, setTreeWidth] = useState(352);
  const treePanelRef = useRef<HTMLDivElement>(null);
  const [requestedDetail, setActiveDetail] = useState<StarRocksDetailTab>('definition');
  const activeDetail = ((requestedDetail === 'preview' || requestedDetail === 'refreshHistory') && !canQuery
    || requestedDetail === 'operations' && !canExecute) ? 'definition' : requestedDetail;
  const [querySql, setQuerySql] = useState('');
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [refreshHistoryLoadedKey, setRefreshHistoryLoadedKey] = useState('');
  const refreshParams = refreshVersion > 0 ? { refresh: true } : undefined;
  const executeQuery = useExecuteStarRocksQuery();
  const mvStatusQuery = useExecuteStarRocksQuery();
  const queryMvStatuses = mvStatusQuery.mutateAsync;
  const refreshTaskNameQuery = useExecuteStarRocksQuery();
  const refreshHistoryQuery = useExecuteStarRocksQuery();

  useEffect(() => {
    if (!openObjectMenu) return undefined;
    const closeMenuOnOutsideClick = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && !target.closest('[data-starrocks-object-menu]')) {
        setOpenObjectMenu('');
      }
    };
    document.addEventListener('pointerdown', closeMenuOnOutsideClick);
    return () => document.removeEventListener('pointerdown', closeMenuOnOutsideClick);
  }, [openObjectMenu]);

  const catalogs = useListStarRocksCatalogs(connectionId, refreshParams, {
    query: {
      enabled: Boolean(connectionId),
      retry: false,
    },
  });
  const catalogRows = useMemo(() => catalogs.data ?? [], [catalogs.data]);
  const remoteSearchEnabled = Boolean(treeKeyword.trim() && connectionId && catalogRows.length);
  const currentRemoteSearch = remoteSearchEnabled && remoteSearchState?.keyword === treeKeyword.trim() ? remoteSearchState : null;
  const visibleRemoteSearchObjects = currentRemoteSearch?.objects ?? [];
  const remoteSearchInProgress = currentRemoteSearch?.searching ?? false;
  const effectiveSelectedCatalog = selectedCatalog;
  const selectedCatalogExists = effectiveSelectedCatalog !== null && catalogRows.some((catalog) => catalog.catalogName === effectiveSelectedCatalog);
  const resolvedCatalog = selectedCatalogExists ? effectiveSelectedCatalog ?? '' : '';
  const catalogAwareParams = resolvedCatalog ? { ...refreshParams, catalogName: resolvedCatalog } : refreshParams;

  const databases = useListStarRocksDatabases(connectionId, catalogAwareParams, {
    query: {
      enabled: Boolean(connectionId && resolvedCatalog),
      retry: false,
    },
  });
  const databaseRows = useMemo(() => databases.data ?? [], [databases.data]);
  const effectiveSelectedDatabase = selectedDatabase;
  const selectedDatabaseExists = effectiveSelectedDatabase !== null && databaseRows.some((database) => database.databaseName === effectiveSelectedDatabase);
  const resolvedDatabase = effectiveSelectedDatabase === null
    ? ''
    : (selectedDatabaseExists ? effectiveSelectedDatabase : '');

  const objects = useListStarRocksObjects(connectionId, resolvedDatabase, catalogAwareParams, {
    query: {
      enabled: Boolean(connectionId && resolvedDatabase),
      retry: false,
    },
  });
  const objectRows = useMemo(() => objects.data ?? [], [objects.data]);
  useEffect(() => {
    const materializedViews = objectRows.filter((object) => object.objectType === 'MATERIALIZED_VIEW' && object.objectName);
    if (!canQuery || !connectionId || !resolvedDatabase || !materializedViews.length) return;
    let cancelled = false;
    const requestId = ++mvStatusRequestId.current;
    const escapedDatabase = resolvedDatabase.replaceAll("'", "''");
    void queryMvStatuses({
      id: connectionId,
      data: { sql: `SELECT TABLE_NAME, IS_ACTIVE FROM information_schema.materialized_views WHERE TABLE_SCHEMA = '${escapedDatabase}';`, limit: 1000 },
    }).then((result) => {
      if (cancelled || requestId !== mvStatusRequestId.current) return;
      const nextStatuses: Record<string, boolean> = {};
      for (const row of result.data ?? []) {
        const entries = Object.entries(row);
        const name = entries.find(([key]) => key.toLowerCase() === 'table_name')?.[1];
        const active = entries.find(([key]) => key.toLowerCase() === 'is_active')?.[1];
        if (name != null && active != null) {
          nextStatuses[starRocksMvStatusKey(resolvedDatabase, String(name))] = ['true', '1'].includes(String(active).toLowerCase());
        }
      }
      setMvActiveStatuses(nextStatuses);
    }).catch(() => {
      if (!cancelled && requestId === mvStatusRequestId.current) setMvActiveStatuses(Object.fromEntries(materializedViews.map((object) => [starRocksMvStatusKey(resolvedDatabase, object.objectName!), null])));
    });
    return () => { cancelled = true; };
  }, [canQuery, connectionId, objectRows, queryMvStatuses, resolvedDatabase]);
  const selectedObjectExists = objectRows.some((object) => object.objectName === selectedObject);
  const resolvedObject = selectedObjectExists ? selectedObject : '';
  const selectedObjectInfo = useMemo(() => objectRows.find((object) => object.objectName === resolvedObject), [objectRows, resolvedObject]);
  const isMaterializedView = selectedObjectInfo?.objectType === 'MATERIALIZED_VIEW';
  const activeCatalogInfo = catalogRows.find((catalog) => catalog.catalogName === resolvedCatalog);
  const activeCatalogMatchesKeyword = matchesStarRocksTreeKeyword(treeKeyword, activeCatalogInfo?.catalogName, activeCatalogInfo?.catalogType);
  const activeDatabaseMatchesKeyword = matchesStarRocksTreeKeyword(treeKeyword, resolvedDatabase);
  const filteredObjectRows = objectRows.filter((object) => (
    !treeKeyword.trim()
    || activeCatalogMatchesKeyword
    || activeDatabaseMatchesKeyword
    || matchesStarRocksTreeKeyword(treeKeyword, object.objectName, objectTypeLabel(object.objectType), `${object.catalogName}.${object.databaseName}.${object.objectName}`)
  ));
  const currentObjectMatchesKeyword = objectRows.some((object) => (
    matchesStarRocksTreeKeyword(treeKeyword, object.objectName, objectTypeLabel(object.objectType), `${object.catalogName}.${object.databaseName}.${object.objectName}`)
  ));
  const filteredDatabaseRows = databaseRows.filter((database) => (
    !treeKeyword.trim()
    || activeCatalogMatchesKeyword
    || matchesStarRocksTreeKeyword(treeKeyword, database.databaseName, `${database.catalogName}.${database.databaseName}`)
    || (database.databaseName === resolvedDatabase && currentObjectMatchesKeyword)
  ));
  const currentDatabaseMatchesKeyword = databaseRows.some((database) => matchesStarRocksTreeKeyword(treeKeyword, database.databaseName, `${database.catalogName}.${database.databaseName}`));
  const filteredCatalogRows = catalogRows.filter((catalog) => (
    !treeKeyword.trim()
    || matchesStarRocksTreeKeyword(treeKeyword, catalog.catalogName, catalog.catalogType)
    || (catalog.catalogName === resolvedCatalog && (currentDatabaseMatchesKeyword || currentObjectMatchesKeyword))
  ));

  useEffect(() => {
    const keyword = treeKeyword.trim();
    if (!keyword) return;
    if (!resolvedCatalog) {
      const matchingCatalog = catalogRows.find((catalog) => matchesStarRocksTreeKeyword(keyword, catalog.catalogName, catalog.catalogType));
      if (matchingCatalog?.catalogName) {
        window.setTimeout(() => {
          setSelectedCatalog(matchingCatalog.catalogName ?? null);
          setSelectedDatabase(null);
          setSelectedObject('');
        }, 0);
      }
      return;
    }
    if (!resolvedDatabase) {
      const matchingDatabase = databaseRows.find((database) => matchesStarRocksTreeKeyword(keyword, database.databaseName));
      if (matchingDatabase?.databaseName) {
        window.setTimeout(() => {
          setSelectedDatabase(matchingDatabase.databaseName ?? null);
          setSelectedObject('');
        }, 0);
      }
      return;
    }
    if (!resolvedObject) {
      const matchingObject = objectRows.find((object) => matchesStarRocksTreeKeyword(keyword, object.objectName, objectTypeLabel(object.objectType), `${object.catalogName}.${object.databaseName}.${object.objectName}`));
      if (matchingObject?.objectName) window.setTimeout(() => setSelectedObject(matchingObject.objectName ?? ''), 0);
    }
  }, [catalogRows, databaseRows, objectRows, resolvedCatalog, resolvedDatabase, resolvedObject, treeKeyword]);

  useEffect(() => {
    const keyword = treeKeyword.trim();
    if (!keyword || !connectionId || !catalogRows.length) return undefined;
    let cancelled = false;
    let matchingDatabase: { catalogName: string; databaseName: string } | null = null;
    const searchCatalogs = [...catalogRows].sort((left, right) => {
      if (left.catalogName === resolvedCatalog) return -1;
      if (right.catalogName === resolvedCatalog) return 1;
      return 0;
    });
    const timer = window.setTimeout(async () => {
      setRemoteSearchState({ keyword, objects: [], searching: true });
      const matches: Array<{ catalogName: string; databaseName: string; objectName: string; objectType?: string | null }> = [];
      const seen = new Set<string>();
      for (const catalog of searchCatalogs) {
        const catalogName = catalog.catalogName?.trim();
        if (!catalogName) continue;
        try {
          const databases = await listStarRocksDatabases(connectionId, { catalogName });
          for (const database of databases) {
            const databaseName = database.databaseName?.trim();
            if (!databaseName) continue;
            if (!matchingDatabase && matchesStarRocksTreeKeyword(keyword, databaseName)) {
              matchingDatabase = { catalogName, databaseName };
            }
            try {
              const objects = await listStarRocksObjects(connectionId, databaseName, { catalogName });
              for (const object of objects) {
                if (!object.objectName || !matchesStarRocksTreeKeyword(keyword, object.objectName, objectTypeLabel(object.objectType))) continue;
                const key = `${catalogName}.${databaseName}.${object.objectName}`;
                if (seen.has(key)) continue;
                seen.add(key);
                matches.push({ catalogName, databaseName, objectName: object.objectName, objectType: object.objectType });
              }
            } catch {
              // Continue searching the remaining databases when one object list cannot be loaded.
            }
          }
        } catch {
          // Ignore catalogs that cannot be searched and continue with the next catalog.
        }
      }
      if (!cancelled) {
        setRemoteSearchState({ keyword, objects: matches, searching: false });
      }
      if (!cancelled && !matches.length && matchingDatabase) {
        setSelectedCatalog(matchingDatabase.catalogName);
        setSelectedDatabase(matchingDatabase.databaseName);
        setSelectedObject('');
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [catalogRows, connectionId, resolvedCatalog, treeKeyword]);
  const refreshHistoryKey = connectionId && resolvedCatalog && resolvedDatabase && resolvedObject
    ? `${connectionId}:${resolvedCatalog}.${resolvedDatabase}.${resolvedObject}`
    : '';

  const schema = useGetStarRocksObjectSchema(connectionId, resolvedDatabase, resolvedObject, catalogAwareParams, {
    query: {
      enabled: Boolean(connectionId && resolvedDatabase && resolvedObject && (activeDetail === 'schema' || activeDetail === 'preview')),
      retry: false,
    },
  });
  const definition = useGetStarRocksObjectDefinition(connectionId, resolvedDatabase, resolvedObject, catalogAwareParams, {
    query: {
      enabled: Boolean(connectionId && resolvedDatabase && resolvedObject && activeDetail === 'definition'),
      retry: false,
    },
  });
  const preview = usePreviewStarRocksObject(connectionId, resolvedDatabase, resolvedObject, { catalogName: resolvedCatalog, limit: STARROCKS_PREVIEW_LIMIT }, {
    query: {
      enabled: Boolean(connectionId && resolvedDatabase && resolvedObject && activeDetail === 'preview'),
      retry: false,
    },
  });
  const partitions = useListStarRocksObjectPartitions(connectionId, resolvedDatabase, resolvedObject, catalogAwareParams, {
    query: {
      enabled: Boolean(connectionId && resolvedDatabase && resolvedObject && activeDetail === 'partitions'),
      retry: false,
    },
  });

  if (!connection) {
    return <div className="p-8 text-center text-sm font-medium text-muted-foreground">请选择 StarRocks 连接。</div>;
  }

  const loadingTree = catalogs.isFetching || databases.isFetching || objects.isFetching;
  const detailLoading = (activeDetail === 'definition' && definition.isFetching)
    || (activeDetail === 'schema' && schema.isFetching)
    || (activeDetail === 'partitions' && partitions.isFetching)
    || (activeDetail === 'preview' && preview.isFetching);
  const detailError = catalogs.error
    || (resolvedCatalog ? databases.error : null)
    || (resolvedDatabase ? objects.error : null)
    || (resolvedDatabase && resolvedObject && activeDetail === 'definition' ? definition.error : null)
    || (resolvedDatabase && resolvedObject && activeDetail === 'schema' ? schema.error : null)
    || (resolvedDatabase && resolvedObject && activeDetail === 'partitions' ? partitions.error : null)
    || (resolvedDatabase && resolvedObject && activeDetail === 'preview' ? preview.error : null);
  const currentPreview = preview.data?.catalogName === resolvedCatalog && preview.data?.databaseName === resolvedDatabase && preview.data?.objectName === resolvedObject ? preview.data : undefined;
  const previewRows = currentPreview?.data ?? [];
  const previewColumns = currentPreview?.columns?.map((column) => column.name ?? '-') ?? [];
  const previewQueried = Boolean(currentPreview);
  const queryResult = executeQuery.data;
  const queryRows = queryResult?.data ?? [];
  const queryColumns = queryResult?.columns?.map((column) => column.name ?? '-') ?? [];
  const refreshHistoryResult = refreshHistoryLoadedKey === refreshHistoryKey ? refreshHistoryQuery.data : undefined;
  const refreshHistoryRows = refreshHistoryResult?.data ?? [];
  const refreshHistoryColumns = refreshHistoryResult?.columns?.map((column) => column.name ?? '-') ?? [];
  const partitionRows = partitions.data?.data ?? [];
  const sortedPartitionRows = sortStarRocksPartitionRows(partitionRows as Array<Record<string, unknown>>);
  const partitionColumns = partitions.data?.columns?.map((column) => column.name ?? '-') ?? [];

  function refreshBrowser() {
    setRefreshVersion((version) => version + 1);
    void catalogs.refetch();
    void databases.refetch();
    if (resolvedDatabase) void objects.refetch();
    if (resolvedDatabase && resolvedObject && activeDetail === 'definition') void definition.refetch();
    if (resolvedDatabase && resolvedObject && (activeDetail === 'schema' || activeDetail === 'preview')) void schema.refetch();
    if (resolvedDatabase && resolvedObject && activeDetail === 'partitions') void partitions.refetch();
    if (resolvedDatabase && resolvedObject && activeDetail === 'preview') void preview.refetch();
    if (resolvedDatabase && resolvedObject && activeDetail === 'refreshHistory') void loadRefreshHistory(true);
  }

  function startTreeResize(event: ReactMouseEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = treeWidth;
    let nextWidth = startWidth;
    const handleMouseMove = (moveEvent: MouseEvent) => {
      nextWidth = Math.min(560, Math.max(280, startWidth + moveEvent.clientX - startX));
      treePanelRef.current?.style.setProperty('width', `min(100%, ${nextWidth}px)`);
    };
    const handleMouseUp = () => {
      setTreeWidth(nextWidth);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  }

  async function handleExecuteQuery() {
    if (!canUseSql || !connectionId || !querySql.trim()) return;
    try {
      await executeQuery.mutateAsync({ id: connectionId, data: { sql: querySql, limit: 1000 } });
      if (!/^\s*(select|with|show|desc|describe|explain)\b/i.test(querySql)) {
        refreshBrowser();
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'StarRocks SQL 命令执行失败'));
    }
  }

  async function executeObjectCommand(sql: string, successMessage: string): Promise<boolean> {
    if (!canExecute || !connectionId) return false;
    try {
      await executeQuery.mutateAsync({ id: connectionId, data: { sql, limit: 1000 } });
      toast.success(successMessage);
      refreshBrowser();
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, 'StarRocks 对象操作失败'));
      return false;
    }
  }

  async function reloadMvActiveStatus(databaseName: string, objectName: string) {
    if (!canQuery || !connectionId) return null;
    const requestId = ++mvStatusRequestId.current;
    const escapedDatabase = databaseName.replaceAll("'", "''");
    const escapedObject = objectName.replaceAll("'", "''");
    try {
      const result = await queryMvStatuses({
        id: connectionId,
        data: { sql: `SELECT IS_ACTIVE FROM information_schema.materialized_views WHERE TABLE_SCHEMA = '${escapedDatabase}' AND TABLE_NAME = '${escapedObject}';`, limit: 1 },
      });
      if (requestId !== mvStatusRequestId.current) return null;
      const raw = result.data?.[0]
        ? Object.entries(result.data[0]).find(([key]) => key.toLowerCase() === 'is_active')?.[1]
        : undefined;
      if (raw == null) return null;
      const active = ['true', '1'].includes(String(raw).toLowerCase());
      setMvActiveStatuses((current) => ({ ...current, [starRocksMvStatusKey(databaseName, objectName)]: active }));
      return active;
    } catch {
      if (requestId === mvStatusRequestId.current) setMvActiveStatuses((current) => ({ ...current, [starRocksMvStatusKey(databaseName, objectName)]: null }));
      return null;
    }
  }

  async function loadRefreshHistory(force = false) {
    if (!connectionId || !resolvedCatalog || !resolvedDatabase || !resolvedObject || !isMaterializedView) return;
    await loadRefreshHistoryFor(resolvedCatalog, resolvedDatabase, resolvedObject, force);
  }

  async function loadRefreshHistoryFor(catalogName: string, databaseName: string, objectName: string, force = false) {
    if (!canQuery || !connectionId || !catalogName || !databaseName || !objectName) return;
    const targetKey = `${connectionId}:${catalogName}.${databaseName}.${objectName}`;
    if (!force && refreshHistoryLoadedKey === targetKey) return;
    try {
      const taskNameResult = await refreshTaskNameQuery.mutateAsync({
        id: connectionId,
        data: {
          limit: 20,
          sql: buildStarRocksRefreshTaskNameSql(databaseName, objectName),
        },
      });
      const taskNames = extractStarRocksTaskNames(taskNameResult.data as Array<Record<string, unknown>>);
      if (!taskNames.length) {
        setRefreshHistoryLoadedKey(targetKey);
        toast.info('当前物化视图暂无可匹配的刷新任务');
        return;
      }
      await refreshHistoryQuery.mutateAsync({
        id: connectionId,
        data: {
          limit: 20,
          sql: buildStarRocksRefreshHistorySql(taskNames),
        },
      });
      setRefreshHistoryLoadedKey(targetKey);
    } catch (error) {
      toast.error(getErrorMessage(error, 'StarRocks 刷新历史读取失败'));
    }
  }

  function switchDetailTab(tab: StarRocksDetailTab) {
    setActiveDetail(tab);
    if (tab === 'refreshHistory') {
      void loadRefreshHistory(false);
    }
  }

  const rightPanelContext = mode === 'browser'
    ? (resolvedCatalog && resolvedDatabase && resolvedObject ? `${resolvedCatalog}.${resolvedDatabase}.${resolvedObject}` : '请选择左侧对象')
    : mode === 'sql'
      ? (resolvedCatalog && resolvedDatabase ? `${resolvedCatalog}.${resolvedDatabase}` : '请选择左侧库或对象')
      : `当前连接：${connection.connectionName ?? connection.feAddress ?? '-'}`;

  return (
    <div className="flex min-h-0 h-full w-full flex-1 flex-col gap-0 bg-slate-50/60 xl:flex-row">
        <div
          ref={treePanelRef}
          className="relative grid min-h-0 min-w-0 grid-rows-[auto_auto_minmax(0,1fr)] border-r border-border-subtle bg-white xl:shrink-0"
          style={{ width: `min(100%, ${treeWidth}px)` }}
        >
          <Tooltip content="拖动调整目录宽度" side="right" className="absolute -right-1 top-0 z-20 hidden h-full w-2 xl:block">
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="拖动调整目录宽度"
              onMouseDown={startTreeResize}
              className="h-full w-full cursor-col-resize bg-zinc-100 transition hover:bg-primary/20"
            />
          </Tooltip>
          <div className="flex h-10 items-center justify-between gap-2 border-b border-border-subtle px-3">
            <div className="flex min-w-0 items-center gap-2">
              <Layers3 className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate text-sm font-bold text-slate-900">Catalog 目录</span>
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-400">{catalogRows.length}</span>
            </div>
            <Tooltip
              content="绕过 3 小时缓存，重新读取 Database、对象列表和当前详情"
              side="right"
              tooltipClassName="whitespace-normal w-60 text-left leading-4"
            >
              <Button size="sm" variant="ghost" className="h-7 w-7 rounded-md px-0" onClick={refreshBrowser} disabled={loadingTree || detailLoading}>
                <RefreshCw className={`h-3.5 w-3.5 ${loadingTree || detailLoading ? 'animate-spin' : ''}`} />
              </Button>
            </Tooltip>
          </div>
          <div className="border-b border-slate-100 p-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                aria-label="搜索 Catalog 目录"
                value={treeKeyword}
                onChange={(event) => setTreeKeyword(event.target.value)}
                placeholder="搜索 Catalog、数据库或对象"
                className="h-8 w-full appearance-none rounded-md border border-slate-200 bg-slate-50 pl-8 pr-8 text-xs font-semibold text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-primary/40 focus:bg-white focus:ring-2 focus:ring-primary/10"
              />
              {treeKeyword ? (
                <button
                  type="button"
                  aria-label="清空目录搜索"
                  onClick={() => setTreeKeyword('')}
                  className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-slate-400 transition hover:bg-slate-200 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          </div>
          <div className="min-h-0 overflow-auto p-3">
            {treeKeyword.trim() ? (
              <div className="mb-3">
                <div className="flex h-7 items-center justify-between border-b border-slate-200 px-1">
                  <span className="text-[10px] font-bold tracking-wide text-slate-400">搜索结果</span>
                  {remoteSearchInProgress ? <span className="text-[10px] font-medium text-slate-400">搜索中…</span> : <span className="text-[10px] font-semibold text-slate-400">{visibleRemoteSearchObjects.length}</span>}
                </div>
                {visibleRemoteSearchObjects.length ? (
                  <div className="py-1">
                    {visibleRemoteSearchObjects.map((result) => {
                      const activeResult = resolvedCatalog === result.catalogName && resolvedDatabase === result.databaseName && resolvedObject === result.objectName;
                      return (
                        <button
                          key={`${result.catalogName}.${result.databaseName}.${result.objectName}`}
                          type="button"
                          onClick={() => {
                            setSelectedCatalog(result.catalogName);
                            setSelectedDatabase(result.databaseName);
                            setSelectedObject(result.objectName);
                            setQuickObjectAction(null);
                          }}
                          className={cn('flex min-h-10 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left transition', activeResult ? 'bg-primary/5 text-primary' : 'text-slate-700 hover:bg-slate-100/80')}
                        >
                          <Table2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[11px] font-bold">{result.objectName}</span>
                            <span className="block truncate text-[10px] font-medium text-slate-400">{result.catalogName} / {result.databaseName}</span>
                          </span>
                          {result.objectType ? <span className="shrink-0 text-[9px] font-semibold text-slate-400">{objectTypeLabel(result.objectType)}</span> : null}
                        </button>
                      );
                    })}
                  </div>
                ) : remoteSearchInProgress ? null : (
                  <div className="px-1 py-2 text-[11px] text-slate-400">没有匹配的对象</div>
                )}
              </div>
            ) : null}
            {catalogs.isLoading ? (
              <div className="px-2 py-8 text-center text-xs font-semibold text-slate-400">正在加载 Catalog...</div>
            ) : filteredCatalogRows.length ? (
              <div className="space-y-2">
                {filteredCatalogRows.map((catalog) => {
                  const catalogName = catalog.catalogName ?? '';
                  const activeCatalog = resolvedCatalog === catalogName;
                  return (
                    <div key={catalogName} className={cn('rounded-lg border bg-white transition', activeCatalog ? 'border-primary/30 shadow-sm' : 'border-slate-200')}>
                      <button
                        type="button"
                        onClick={() => {
                          if (activeCatalog) {
                            setSelectedCatalog(null);
                            setSelectedDatabase(null);
                          } else {
                            setSelectedCatalog(catalogName);
                            setSelectedDatabase(null);
                          }
                          setSelectedObject('');
                          setRefreshHistoryLoadedKey('');
                        }}
                        className={cn(
                          'flex min-h-11 w-full items-center gap-2 px-3 py-2 text-left text-xs font-bold transition',
                          activeCatalog ? 'bg-primary/5 text-primary' : 'text-slate-700 hover:bg-slate-50 hover:text-primary',
                        )}
                      >
                        {activeCatalog ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                        <Layers3 className="h-3.5 w-3.5 shrink-0" />
                          <span className="min-w-0 flex-1">
                            <Tooltip asChild content={catalogName}><span className="block truncate">{catalogName}</span></Tooltip>
                            <span className="mt-0.5 block truncate text-[11px] font-semibold text-slate-400">{catalog.catalogType || 'Catalog'}</span>
                          </span>
                        {activeCatalog ? <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-400">{databaseRows.length} DB</span> : null}
                      </button>

                      {activeCatalog ? (
                        <div className="border-t border-slate-100 bg-slate-50/50 p-1.5">
                          {databases.isLoading ? (
                            <div className="px-7 py-4 text-xs font-semibold text-slate-400">正在加载 Database...</div>
                          ) : filteredDatabaseRows.length ? (
                            <div className="space-y-1">
                              {filteredDatabaseRows.map((database) => {
                                const databaseName = database.databaseName ?? '';
                                const activeDatabase = resolvedDatabase === databaseName;
                                return (
                                  <div key={`${catalogName}.${databaseName}`} className={cn('rounded-md border bg-white transition', activeDatabase ? 'border-primary/20' : 'border-transparent')}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedDatabase(resolvedDatabase === databaseName ? '' : databaseName);
                                        setSelectedObject('');
                                      }}
                                      className={cn(
                                        'flex h-9 w-full items-center gap-2 px-2 text-left text-xs font-bold transition',
                                        activeDatabase ? 'bg-primary/5 text-primary' : 'text-slate-700 hover:bg-slate-50 hover:text-primary',
                                      )}
                                    >
                                      {activeDatabase ? <ChevronDown className="h-3.5 w-3.5 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" />}
                                      <Database className="h-3.5 w-3.5 shrink-0" />
                                      <Tooltip asChild content={databaseName}><span className="min-w-0 flex-1 truncate">{databaseName}</span></Tooltip>
                                      {activeDatabase ? <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-400">{objectRows.length} 对象</span> : null}
                                    </button>

                                    {activeDatabase ? (
                                      <div className="border-t border-slate-100 p-1.5 pl-7">
                                        {objects.isFetching ? (
                                          <div className="px-2 py-3 text-xs font-semibold text-slate-400">加载对象...</div>
                                        ) : filteredObjectRows.length ? (
                                          filteredObjectRows.map((object) => {
                                            const objectName = object.objectName ?? '';
                                            const activeObject = resolvedObject === objectName;
                                            const mvIsActive = object.objectType === 'MATERIALIZED_VIEW' ? mvActiveStatuses[starRocksMvStatusKey(databaseName, objectName)] : undefined;
                                            const statusTarget = mvIsActive === true ? 'INACTIVE' : 'ACTIVE';
                                            const statusActionLabel = mvIsActive === true ? '停用' : '启用';
                                            const canRefreshPaimonMetadata = activeCatalogInfo?.catalogType?.trim().toLowerCase() === 'paimon'
                                              && object.objectType !== 'VIEW'
                                              && object.objectType !== 'MATERIALIZED_VIEW';
                                            const objectQualifiedName = [resolvedCatalog, databaseName, objectName].map(quoteSqlIdentifier).join('.');
                                            const dropObjectSql = object.objectType === 'MATERIALIZED_VIEW'
                                              ? buildStarRocksMaterializedViewDropSql(resolvedCatalog, databaseName, objectName)
                                              : object.objectType === 'VIEW' ? `DROP VIEW ${objectQualifiedName};` : `DROP TABLE ${objectQualifiedName};`;
                                            return (
                                              <div key={`${catalogName}.${databaseName}.${objectName}`} className={`flex h-8 w-full items-center rounded-md transition ${
                                                activeObject ? 'bg-primary/10 text-primary' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                                              }`}>
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setSelectedObject(objectName);
                                                    setOpenObjectMenu('');
                                                    setQuickObjectAction(null);
                                                    if (activeDetail === 'refreshHistory' && object.objectType !== 'MATERIALIZED_VIEW') {
                                                      setActiveDetail('definition');
                                                    } else if (activeDetail === 'refreshHistory' && object.objectType === 'MATERIALIZED_VIEW') {
                                                      setTimeout(() => {
                                                        void loadRefreshHistoryFor(resolvedCatalog, databaseName, objectName, true);
                                                      }, 0);
                                                    }
                                                  }}
                                                  className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-xs font-semibold"
                                                >
                                                  <Table2 className="h-3.5 w-3.5 shrink-0" />
                                                  <Tooltip asChild content={objectName}><span className="min-w-0 flex-1 truncate">{objectName}</span></Tooltip>
                                                  <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-400">{objectTypeLabel(object.objectType)}</span>
                                                  {object.objectType === 'MATERIALIZED_VIEW' ? <Tooltip asChild content={mvIsActive === true ? 'ACTIVE（启用）' : mvIsActive === false ? 'INACTIVE（停用）' : '状态未知'}><span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black ${mvIsActive === true ? 'bg-emerald-50 text-emerald-700' : mvIsActive === false ? 'bg-slate-100 text-slate-600' : 'bg-amber-50 text-amber-700'}`}>{mvIsActive === true ? '启用' : mvIsActive === false ? '停用' : '未知'}</span></Tooltip> : null}
                                                </button>
                                                {canExecute && <div className="relative shrink-0 pr-1" data-starrocks-object-menu>
                                                  <Tooltip asChild content="更多操作"><button
                                                    type="button"
                                                    aria-label={`打开 ${objectName} 操作菜单`}
                                                    onClick={(event) => {
                                                      event.stopPropagation();
                                                      setOpenObjectMenu(openObjectMenu === objectName ? '' : objectName);
                                                    }}
                                                    className={`flex h-6 w-6 items-center justify-center rounded-md ${openObjectMenu === objectName ? 'bg-white text-primary shadow-sm' : 'text-slate-400 hover:bg-white hover:text-slate-700'}`}
                                                  >
                                                    <MoreHorizontal className="h-3.5 w-3.5" />
                                                  </button></Tooltip>
                                                  {openObjectMenu === objectName ? (
                                                    <div className="absolute right-1 top-7 z-30 w-52 rounded-lg border border-slate-200 bg-white p-1.5 shadow-xl">
                                                      {canRefreshPaimonMetadata ? (
                                                        <Tooltip asChild content={<code>{buildStarRocksExternalTableRefreshSql(resolvedCatalog, databaseName, objectName)}</code>} tooltipClassName="max-w-[min(90vw,48rem)] whitespace-pre-wrap break-all">
                                                        <span className="block"><button
                                                          type="button"
                                                          disabled={executeQuery.isPending}
                                                          onClick={() => {
                                                            setOpenObjectMenu('');
                                                            void executeObjectCommand(
                                                              buildStarRocksExternalTableRefreshSql(resolvedCatalog, databaseName, objectName),
                                                              'Paimon 外部表元数据刷新已提交',
                                                            );
                                                          }}
                                                          className="flex w-full rounded-md px-2.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                                        >
                                                          刷新元数据
                                                        </button></span>
                                                        </Tooltip>
                                                      ) : null}
                                                      {object.objectType === 'MATERIALIZED_VIEW' ? (
                                                        <>
                                                          <Tooltip asChild content={<code>{buildStarRocksMaterializedViewStatusSql(databaseName, objectName, statusTarget)}</code>} tooltipClassName="max-w-[min(90vw,48rem)] whitespace-pre-wrap break-all">
                                                            <span className="block"><button
                                                              type="button"
                                                              disabled={executeQuery.isPending || mvIsActive == null}
                                                              onClick={async () => {
                                                                setOpenObjectMenu('');
                                                                const succeeded = await executeObjectCommand(
                                                                  buildStarRocksMaterializedViewStatusSql(databaseName, objectName, statusTarget),
                                                                  `物化视图已${statusActionLabel}`,
                                                                );
                                                                if (succeeded) await reloadMvActiveStatus(databaseName, objectName);
                                                              }}
                                                              className="mt-0.5 flex w-full rounded-md px-2.5 py-2 text-left text-xs font-bold text-amber-800 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-40"
                                                            >{mvIsActive == null ? '状态未知' : statusActionLabel}</button></span>
                                                          </Tooltip>
                                                          <Tooltip asChild content={<code>{buildStarRocksMaterializedViewRefreshSql(resolvedCatalog, databaseName, objectName)}</code>} tooltipClassName="max-w-[min(90vw,48rem)] whitespace-pre-wrap break-all">
                                                          <span className="block"><button
                                                            type="button"
                                                            disabled={executeQuery.isPending}
                                                            onClick={() => {
                                                              setOpenObjectMenu('');
                                                              void executeObjectCommand(buildStarRocksMaterializedViewRefreshSql(resolvedCatalog, databaseName, objectName), '物化视图刷新已提交');
                                                            }}
                                                            className="mt-0.5 flex w-full rounded-md px-2.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                                          >
                                                            刷新
                                                          </button></span>
                                                          </Tooltip>
                                                          <Tooltip asChild content={<code>{buildStarRocksMaterializedViewRefreshSql(resolvedCatalog, databaseName, objectName, true)}</code>} tooltipClassName="max-w-[min(90vw,48rem)] whitespace-pre-wrap break-all">
                                                          <span className="block"><button
                                                            type="button"
                                                            disabled={executeQuery.isPending}
                                                            onClick={() => {
                                                              setOpenObjectMenu('');
                                                              void executeObjectCommand(buildStarRocksMaterializedViewRefreshSql(resolvedCatalog, databaseName, objectName, true), '物化视图全量刷新已提交');
                                                            }}
                                                            className="mt-0.5 flex w-full rounded-md px-2.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                                          >
                                                            全量刷新
                                                          </button></span>
                                                          </Tooltip>
                                                          <Tooltip asChild content={<code>{buildStarRocksMaterializedViewCancelSql(resolvedCatalog, databaseName, objectName)}</code>} tooltipClassName="max-w-[min(90vw,48rem)] whitespace-pre-wrap break-all">
                                                          <span className="block"><button
                                                            type="button"
                                                            disabled={executeQuery.isPending}
                                                            onClick={() => {
                                                              setOpenObjectMenu('');
                                                              void executeObjectCommand(buildStarRocksMaterializedViewCancelSql(resolvedCatalog, databaseName, objectName), '物化视图刷新已取消');
                                                            }}
                                                            className="mt-0.5 flex w-full rounded-md px-2.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                                          >
                                                            取消刷新
                                                          </button></span>
                                                          </Tooltip>
                                                        </>
                                                      ) : null}
                                                      <Tooltip asChild content={<code>{`TRUNCATE TABLE ${objectQualifiedName};`}</code>} tooltipClassName="max-w-[min(90vw,48rem)] whitespace-pre-wrap break-all">
                                                      <span className="block"><button
                                                        type="button"
                                                        disabled={object.objectType === 'VIEW'}
                                                        onClick={() => {
                                                          setSelectedObject(objectName);
                                                          setOpenObjectMenu('');
                                                          setQuickObjectAction({ action: 'truncate', objectName });
                                                          setActiveDetail('operations');
                                                        }}
                                                        className="mt-0.5 flex w-full rounded-md px-2.5 py-2 text-left text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                                      >
                                                        清空表
                                                      </button></span>
                                                      </Tooltip>
                                                      <Tooltip asChild content={<code>{dropObjectSql}</code>} tooltipClassName="max-w-[min(90vw,48rem)] whitespace-pre-wrap break-all">
                                                      <span className="block"><button
                                                        type="button"
                                                        onClick={() => {
                                                          setSelectedObject(objectName);
                                                          setOpenObjectMenu('');
                                                          setQuickObjectAction({ action: 'drop', objectName });
                                                          setActiveDetail('operations');
                                                        }}
                                                        className="mt-0.5 flex w-full rounded-md px-2.5 py-2 text-left text-xs font-bold text-rose-600 hover:bg-rose-50"
                                                      >
                                                        删除{objectTypeLabel(object.objectType)}
                                                      </button></span>
                                                      </Tooltip>
                                                    </div>
                                                  ) : null}
                                                </div>}
                                              </div>
                                            );
                                          })
                                        ) : (
                                          <div className="px-2 py-3 text-xs font-semibold text-slate-400">{treeKeyword.trim() ? '当前数据库没有匹配对象' : '暂无对象'}</div>
                                        )}
                                      </div>
                                    ) : null}
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="px-7 py-4 text-xs font-semibold text-slate-400">{treeKeyword.trim() ? '当前 Catalog 没有匹配数据库或对象' : '当前 Catalog 暂无 Database'}</div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="px-2 py-8 text-center text-xs font-semibold text-slate-400">{treeKeyword.trim() ? '没有匹配的 Catalog、数据库或对象' : '暂无可见 Catalog'}</div>
            )}
          </div>
        </div>

        <div className="grid min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] bg-white">
          <div className="flex h-10 items-center justify-between gap-3 border-b border-border-subtle px-4">
            <div className="min-w-0 truncate text-xs font-bold text-slate-500">{rightPanelContext}</div>
            <div className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 p-0.5">
              <StarRocksCompactTabButton
                active={mode === 'browser'}
                icon={<DatabaseZap className="h-3.5 w-3.5" />}
                label="元数据"
                onClick={() => onModeChange('browser')}
              />
              {canUseSql && <StarRocksCompactTabButton
                active={mode === 'sql'}
                icon={<Play className="h-3.5 w-3.5" />}
                label="SQL 命令"
                onClick={() => onModeChange('sql')}
              />}
            </div>
          </div>

          {mode === 'sql' ? (
            <div className="min-h-0 overflow-auto bg-white p-5">
              <StarRocksSqlCommandPanel
                catalogType={activeCatalogInfo?.catalogType}
                columns={queryColumns}
                disabled={executeQuery.isPending}
                onChangeSql={setQuerySql}
                onSubmit={handleExecuteQuery}
                quickCommands={buildStarRocksQuickCommands(resolvedCatalog, resolvedDatabase, resolvedObject)
                  .filter(({ sql }) => /^CREATE\b/i.test(sql) ? canExecute : canQuery)}
                queried={Boolean(queryResult)}
                rows={queryRows as Array<Record<string, unknown>>}
                sql={querySql}
              />
            </div>
          ) : (
            <div className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] bg-white">
              <div className="flex h-9 items-center justify-start border-b border-border-subtle px-3">
                <div className="flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                  {[
                    { key: 'definition', label: '定义', icon: FileText },
                    { key: 'schema', label: 'Schema', icon: Columns3 },
                    { key: 'partitions', label: '分区', icon: Table2 },
                    ...(isMaterializedView && canQuery ? [{ key: 'refreshHistory', label: '刷新历史', icon: FileClock }] : []),
                    ...(canQuery ? [{ key: 'preview', label: '预览', icon: Eye }] : []),
                    ...(canExecute ? [{ key: 'operations', label: '操作', icon: Play }] : []),
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => switchDetailTab(item.key as StarRocksDetailTab)}
                        className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-bold transition ${
                          activeDetail === item.key ? 'bg-white text-primary shadow-sm' : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="min-h-0 overflow-auto p-3">
            {detailError ? (
              <div className="rounded-lg border border-rose-100 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
                {formatStarRocksBrowserError(getErrorMessage(detailError, '请检查连接、账号权限和默认库'))}
              </div>
            ) : !resolvedDatabase || !resolvedObject ? (
              <div className="flex h-full min-h-[360px] items-center justify-center text-sm font-medium text-muted-foreground">请选择左侧对象。</div>
            ) : detailLoading ? (
              <div className="flex h-full min-h-[360px] items-center justify-center text-sm font-medium text-muted-foreground">正在加载 StarRocks 元数据...</div>
            ) : activeDetail === 'operations' ? (
              <StarRocksObjectOperationsPanel
                catalogName={resolvedCatalog}
                catalogType={activeCatalogInfo?.catalogType}
                databaseName={resolvedDatabase}
                disabled={executeQuery.isPending}
                mvActiveStatus={mvActiveStatuses[starRocksMvStatusKey(resolvedDatabase, resolvedObject)] ?? null}
                objectName={resolvedObject}
                objectType={selectedObjectInfo?.objectType}
                onRefreshMvActiveStatus={reloadMvActiveStatus}
                partitionsLoading={partitions.isFetching}
                partitionRows={sortedPartitionRows}
                quickAction={quickObjectAction?.objectName === resolvedObject ? quickObjectAction.action : null}
                onQuickActionHandled={() => setQuickObjectAction(null)}
                onExecute={executeObjectCommand}
              />
            ) : activeDetail === 'definition' ? (
              <StarRocksDefinitionPanel definition={definition.data} isPaimonCatalog={isStarRocksPaimonCatalog(activeCatalogInfo?.catalogType)} />
            ) : activeDetail === 'schema' ? (
              <SimpleTable
                columns={['字段', '类型', '可空', '键', '默认值', '扩展', '注释']}
                rows={(schema.data?.columns ?? []).map((column) => [
                  column.name ?? '-',
                  column.type ?? '-',
                  column.nullable ?? '-',
                  column.key ?? '-',
                  column.defaultValue ?? '-',
                  formatStarRocksColumnExtra(column.extra),
                  column.comment || '-',
                ])}
                empty="暂无 Schema 信息"
              />
            ) : activeDetail === 'partitions' ? (
              sortedPartitionRows.length ? (
                <ObjectTable columns={partitionColumns} rows={sortedPartitionRows} />
              ) : (
                <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
                  {partitions.data ? '当前对象暂无分区信息' : '正在等待分区信息'}
                </div>
              )
            ) : activeDetail === 'refreshHistory' ? (
              <StarRocksRefreshHistoryPanel
                columns={refreshHistoryColumns}
                disabled={refreshTaskNameQuery.isPending || refreshHistoryQuery.isPending}
                error={refreshTaskNameQuery.error || refreshHistoryQuery.error}
                loaded={Boolean(refreshHistoryResult)}
                onRefresh={() => loadRefreshHistory(true)}
                rows={refreshHistoryRows as Array<Record<string, unknown>>}
              />
            ) : activeDetail === 'preview' ? (
              <div className="grid min-h-[520px] w-full grid-rows-[auto_minmax(0,1fr)] gap-3">
                <div className="flex h-10 items-center justify-between gap-3 rounded-lg border border-border-subtle bg-slate-50 px-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-700">数据预览</div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                      {previewQueried ? `已返回 ${previewRows.length} 条，预览上限 ${STARROCKS_PREVIEW_LIMIT} 条` : `自动读取前 ${STARROCKS_PREVIEW_LIMIT} 条`}
                    </div>
                  </div>
                  <Button size="sm" className="h-7" variant="primary" disabled={preview.isFetching} onClick={() => void preview.refetch()}>
                    {preview.isFetching ? '查询中...' : '刷新预览'}
                  </Button>
                </div>
                {previewRows.length ? (
                <ObjectTable
                  columnLabels={Object.fromEntries((schema.data?.columns ?? []).map((column) => [column.name ?? '', column.comment ?? '']))}
                  columns={previewColumns}
                  rows={previewRows as Array<Record<string, unknown>>}
                />
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200 px-4 py-10 text-center text-sm font-medium text-slate-400">
                    {previewQueried ? `查询完成，返回 0 条，预览上限 ${STARROCKS_PREVIEW_LIMIT} 条` : preview.isFetching ? `正在读取前 ${STARROCKS_PREVIEW_LIMIT} 条数据` : `选择对象后自动读取前 ${STARROCKS_PREVIEW_LIMIT} 条数据`}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
          )}
      </div>
    </div>
  );
}

type StarRocksDetailTab = 'definition' | 'schema' | 'partitions' | 'refreshHistory' | 'preview' | 'operations';
