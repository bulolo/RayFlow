'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { toast } from '@/lib/toast';
import type { ColumnInfo, JobRequest, FlinkSqlPreviewRequest } from '@/shared/api';
import type { PreviewData } from '@/features/development/components/job-editor-panels';
import { getSqlRuntimeModeWarning } from '@/features/development/lib/job-command-preview';
import { SQL_PREVIEW_LIMIT } from '@/features/development/lib/job-forms';
import { getErrorMessage } from '@/lib/error-message';
import { ApiError, getFlinkSqlPreview, stopFlinkSqlPreview } from '@/shared/api';

type PreviewMutation = {
  mutateAsync: (input: { data: FlinkSqlPreviewRequest & { jobName?: string } }) => Promise<PreviewResponseLike | undefined>;
};

type PreviewResponseLike = {
  columns?: ColumnInfo[];
  data?: Array<Record<string, unknown>>;
  message?: string;
  previewType?: string;
  truncated?: boolean;
  changeLog?: Array<Record<string, unknown>>;
  eventCount?: number;
  jobId?: string;
  status?: string;
};

type ActivePreview = { clusterId: number; jobId: string };
type PreviewContextKey = number | null | undefined;
type PreviewSession = {
  activePreview: ActivePreview | null;
  previewData: PreviewData | null;
  previewLoading: boolean;
};

interface UseDevelopmentSqlPreviewOptions {
  contextKey?: number | null;
  draft: JobRequest;
  previewSql: PreviewMutation;
  setPreviewHeight: React.Dispatch<React.SetStateAction<number>>;
}

const EMPTY_SESSION: PreviewSession = {
  activePreview: null,
  previewData: null,
  previewLoading: false,
};
const EMPTY_ACTIVE_JOB_IDS: number[] = [];

function createPreviewSessionStore() {
  const sessions = new Map<PreviewContextKey, PreviewSession>();
  const listeners = new Set<() => void>();
  let activeJobIds: number[] = [];
  const refreshActiveJobIds = () => {
    activeJobIds = Array.from(sessions.entries())
      .filter((entry): entry is [number, PreviewSession] => typeof entry[0] === 'number' && entry[1].activePreview !== null)
      .map(([key]) => key);
  };
  return {
    get(key: PreviewContextKey) {
      return sessions.get(key) ?? EMPTY_SESSION;
    },
    update(key: PreviewContextKey, patch: Partial<PreviewSession>) {
      sessions.set(key, { ...(sessions.get(key) ?? EMPTY_SESSION), ...patch });
      refreshActiveJobIds();
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    entries() {
      return sessions.entries();
    },
    getActiveJobIds() {
      return activeJobIds;
    },
    clear() {
      sessions.clear();
      refreshActiveJobIds();
      for (const listener of listeners) listener();
    },
  };
}

function toPreviewData(res: PreviewResponseLike | undefined): PreviewData {
  return {
    previewType: res?.previewType,
    message: res?.message,
    truncated: res?.truncated,
    columns: res?.columns ?? [],
    data: (res?.data ?? []) as Array<Record<string, unknown>>,
    changeLog: (res?.changeLog ?? []) as Array<Record<string, unknown>>,
    eventCount: res?.eventCount,
    jobId: res?.jobId,
    status: res?.status,
  };
}

export function useDevelopmentSqlPreview({
  contextKey,
  draft,
  previewSql,
  setPreviewHeight,
}: UseDevelopmentSqlPreviewOptions) {
  const [sessionStore] = useState(createPreviewSessionStore);
  const pollingRef = useRef(false);
  const submittingContextsRef = useRef(new Set<PreviewContextKey>());
  const requestGenerationsRef = useRef(new Map<PreviewContextKey, number>());

  const sessionFor = useCallback((key: PreviewContextKey) => {
    return sessionStore.get(key);
  }, [sessionStore]);

  const updateSession = useCallback((key: PreviewContextKey, patch: Partial<PreviewSession>) => {
    sessionStore.update(key, patch);
  }, [sessionStore]);

  const nextGeneration = useCallback((key: PreviewContextKey) => {
    const next = (requestGenerationsRef.current.get(key) ?? 0) + 1;
    requestGenerationsRef.current.set(key, next);
    return next;
  }, []);

  const currentSession = useSyncExternalStore(
    sessionStore.subscribe,
    () => sessionStore.get(contextKey),
    () => EMPTY_SESSION,
  );
  const activePreviewJobIds = useSyncExternalStore(
    sessionStore.subscribe,
    sessionStore.getActiveJobIds,
    () => EMPTY_ACTIVE_JOB_IDS,
  );
  const activePreview = currentSession.activePreview;
  const previewData = currentSession.previewData;
  const previewLoading = currentSession.previewLoading;

  useEffect(() => () => {
    for (const [key, session] of sessionStore.entries()) {
      nextGeneration(key);
      const preview = session.activePreview;
      if (preview) void stopFlinkSqlPreview(preview.jobId, { clusterId: preview.clusterId }).catch(() => undefined);
    }
    sessionStore.clear();
  }, [nextGeneration, sessionStore]);

  useEffect(() => {
    if (!activePreview) return;
    const pollingContext = contextKey;
    let disposed = false;
    const poll = async () => {
      if (pollingRef.current) return;
      pollingRef.current = true;
      const generation = requestGenerationsRef.current.get(pollingContext);
      try {
        const result = await getFlinkSqlPreview(activePreview.jobId, { clusterId: activePreview.clusterId });
        if (disposed || requestGenerationsRef.current.get(pollingContext) !== generation) return;
        const terminal = ['FINISHED', 'FAILED', 'CANCELED', 'SUSPENDED'].includes(result.status ?? '');
        updateSession(pollingContext, {
          previewData: toPreviewData(result as unknown as PreviewResponseLike),
          activePreview: terminal ? null : activePreview,
          previewLoading: false,
        });
      } catch (error) {
        if (!disposed && requestGenerationsRef.current.get(pollingContext) === generation) {
          if (error instanceof ApiError && error.status === 404) {
            updateSession(pollingContext, { activePreview: null, previewLoading: false });
            toast.error('预览会话已失效，请到 Flink UI 确认作业状态', { id: `preview-poll-${activePreview.jobId}` });
            return;
          }
          // Keep the job handle so a transient read failure does not orphan the running job.
          updateSession(pollingContext, { previewLoading: false });
          toast.error(getErrorMessage(error, '读取调试结果失败，将继续重试，可手动停止'), { id: `preview-poll-${activePreview.jobId}` });
        }
      } finally {
        pollingRef.current = false;
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 1000);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, [activePreview, contextKey, updateSession]);

  async function handlePreview(previewHeight: number, parallelism?: number, timeoutSeconds?: number) {
    if (!draft.clusterId) {
      toast.error('请先选择 Flink 运行时');
      return;
    }
    if (!draft.content?.trim()) {
      toast.error('请输入 SQL 内容');
      return;
    }
    const runtimeWarning = getSqlRuntimeModeWarning(draft.content, draft.runtimeMode);
    if (runtimeWarning) {
      toast.error(runtimeWarning);
      return;
    }
    if (submittingContextsRef.current.has(contextKey)) return;
    if (previewHeight < 140) setPreviewHeight(224);

    const requestContext = contextKey;
    submittingContextsRef.current.add(requestContext);
    try {
      const generation = nextGeneration(requestContext);
      const previous = sessionFor(requestContext).activePreview;
      const activeCount = Array.from(sessionStore.entries())
        .filter(([, session]) => session.activePreview || session.previewLoading).length;
      if (!previous && activeCount >= 3) {
        toast.error('最多同时运行 3 个调试预览，请先停止或关闭一个预览标签');
        return;
      }
      if (previous) {
        try {
          await stopFlinkSqlPreview(previous.jobId, { clusterId: previous.clusterId });
        } catch (error) {
          toast.error(getErrorMessage(error, '旧调试预览停止失败，已取消新预览提交'));
          return;
        }
        if (requestGenerationsRef.current.get(requestContext) !== generation) return;
      }
      updateSession(requestContext, { activePreview: null, previewData: null, previewLoading: true });

      try {
        const res = await previewSql.mutateAsync({
          data: {
            clusterId: draft.clusterId,
            sql: draft.content,
            jobName: draft.jobName,
            dependencyRefs: draft.dependencyRefs,
            limit: SQL_PREVIEW_LIMIT,
            parallelism,
            timeoutSeconds,
            runtimeMode: draft.runtimeMode ?? 'STREAMING',
          },
        });
        if (requestGenerationsRef.current.get(requestContext) !== generation) {
          if (res?.jobId && res.status === 'RUNNING') {
            await stopFlinkSqlPreview(res.jobId, { clusterId: draft.clusterId }).catch(() => undefined);
          }
          return;
        }
        const nextPreview = res?.jobId && res.status === 'RUNNING'
          ? { clusterId: draft.clusterId, jobId: res.jobId }
          : null;
        updateSession(requestContext, {
          previewData: toPreviewData(res),
          activePreview: nextPreview,
          previewLoading: false,
        });
      } catch (error) {
        if (requestGenerationsRef.current.get(requestContext) !== generation) return;
        updateSession(requestContext, { previewLoading: false });
        toast.error(getErrorMessage(error, 'SQL 调试预览失败'));
      }
    } finally {
      submittingContextsRef.current.delete(requestContext);
    }
  }

  async function stopPreviewForContext(key: PreviewContextKey, showResult = false) {
    nextGeneration(key);
    const preview = sessionFor(key).activePreview;
    if (!preview) {
      updateSession(key, { previewLoading: false });
      return true;
    }
    try {
      const result = await stopFlinkSqlPreview(preview.jobId, { clusterId: preview.clusterId });
      updateSession(key, {
        previewData: showResult ? toPreviewData(result as unknown as PreviewResponseLike) : null,
        activePreview: null,
        previewLoading: false,
      });
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        updateSession(key, { activePreview: null, previewLoading: false });
        toast.error('预览会话已失效，请到 Flink UI 确认作业状态');
        return true;
      }
      toast.error(getErrorMessage(error, '停止调试失败，预览任务仍可能在 Flink 中运行'));
      return false;
    }
  }

  async function stopPreview() {
    return stopPreviewForContext(contextKey, true);
  }

  async function stopPreviewsForContexts(keys: number[]) {
    const results = await Promise.all(keys.map((key) => stopPreviewForContext(key)));
    return results.every(Boolean);
  }

  function setPreviewData(value: PreviewData | null) {
    updateSession(contextKey, { previewData: value });
  }

  return {
    handlePreview,
    activePreviewJobIds,
    previewData,
    previewLoading,
    previewRunning: activePreview !== null,
    setPreviewData,
    stopPreview,
    stopPreviewsForContexts,
  };
}
