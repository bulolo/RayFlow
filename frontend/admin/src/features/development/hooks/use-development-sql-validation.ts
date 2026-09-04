'use client';

import { useCallback, useState } from 'react';
import { toast } from 'sonner';
import type { FlinkJobRequest } from '@/shared/api';
import { useValidateFlinkSql } from '@/shared/api';
import { formatSql } from '@/features/development/lib/job-forms';
import type { SqlValidationDiagnostic } from '@/features/development/lib/sql-editor-diagnostics';
import { formatSqlCheckOutput } from '@/features/development/lib/sql-check-output';
import { findLastSqlSetValue, replaceLastSqlRuntimeMode } from '@/features/development/lib/job-command-preview';
import { getErrorMessage } from '@/lib/error-message';

export function useDevelopmentSqlValidation({
  draft,
  isSql,
  previewHeight,
  setDraft,
  setPreviewHeight,
  setPreviewTab,
}: {
  draft: FlinkJobRequest;
  isSql: boolean;
  previewHeight: number;
  setDraft: (draft: FlinkJobRequest | ((current: FlinkJobRequest) => FlinkJobRequest)) => void;
  setPreviewHeight: (height: number) => void;
  setPreviewTab: (tab: 'result' | 'output') => void;
}) {
  const [sqlCheckOutputText, setSqlCheckOutputText] = useState('');
  const [sqlCheckLoading, setSqlCheckLoading] = useState(false);
  const [sqlValidationDiagnostic, setSqlValidationDiagnostic] = useState<SqlValidationDiagnostic | null>(null);
  const validateSql = useValidateFlinkSql();

  const resetSqlValidation = useCallback(() => {
    setSqlValidationDiagnostic(null);
    setSqlCheckOutputText('');
  }, []);

  async function handleFormatSql() {
    if (!isSql) return;
    const content = draft.content?.trim();
    if (!content) {
      toast.error('请输入 SQL 内容');
      return;
    }
    try {
      setDraft({ ...draft, content: await formatSql(content) });
    } catch (error) {
      toast.error(getErrorMessage(error, 'SQL 格式化失败'));
    }
  }

  function handleDraftChange(nextDraft: FlinkJobRequest) {
    let resolvedDraft = nextDraft;
    if (nextDraft.jobType === 'SQL') {
      if (nextDraft.content !== draft.content) {
        const sqlRuntimeMode = findLastSqlSetValue(nextDraft.content, 'execution.runtime-mode')?.trim().toUpperCase();
        if (sqlRuntimeMode === 'BATCH' || sqlRuntimeMode === 'STREAMING') {
          resolvedDraft = { ...nextDraft, runtimeMode: sqlRuntimeMode };
        }
      } else if (nextDraft.runtimeMode !== draft.runtimeMode) {
        const runtimeMode = nextDraft.runtimeMode === 'BATCH' ? 'BATCH' : 'STREAMING';
        resolvedDraft = {
          ...nextDraft,
          content: replaceLastSqlRuntimeMode(nextDraft.content, runtimeMode),
        };
      }
    }
    if (resolvedDraft.content !== draft.content) resetSqlValidation();
    setDraft(resolvedDraft);
  }

  async function handleValidateSql() {
    if (!draft.clusterId) {
      toast.error('请先选择 Flink 运行时');
      return;
    }
    if (!draft.content?.trim()) {
      toast.error('请输入 SQL 内容');
      return;
    }
    setSqlCheckOutputText('');
    setPreviewTab('output');
    if (previewHeight < 180) setPreviewHeight(260);
    setSqlCheckLoading(true);
    try {
      const result = await validateSql.mutateAsync({
        data: {
          clusterId: draft.clusterId,
          sql: draft.content,
          runtimeMode: draft.runtimeMode ?? 'STREAMING',
        },
      });
      setSqlCheckOutputText(formatSqlCheckOutput(result));
      if (result.valid) {
        setSqlValidationDiagnostic(null);
        toast.success(result.message || `SQL 检查通过，共 ${result.statementCount ?? 0} 条语句`);
        return;
      }
      const firstError = result.results?.find((item) => !item.parseTrue || !item.explainTrue);
      setSqlValidationDiagnostic({
        line: result.line ?? 1,
        column: result.column ?? 1,
        message: firstError?.error || result.message || 'SQL 检查失败',
      });
      toast.error(result.message || 'SQL 检查失败');
    } catch (error) {
      const message = getErrorMessage(error, 'SQL 检查失败');
      setSqlCheckOutputText(message);
      toast.error(message);
    } finally {
      setSqlCheckLoading(false);
    }
  }

  return {
    handleDraftChange,
    handleFormatSql,
    handleValidateSql,
    resetSqlValidation,
    setSqlCheckOutputText,
    setSqlValidationDiagnostic,
    sqlCheckLoading,
    sqlCheckOutputText,
    sqlValidationDiagnostic,
    validatingSql: validateSql.isPending,
  };
}
