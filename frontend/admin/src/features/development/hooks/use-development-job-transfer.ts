'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import {
  type FlinkRuntimeResponse,
  type FlinkJobCopyRequest,
  type FlinkJobExportDocument,
  type FlinkJobImportValidationResponse,
  type FlinkJobResponse,
  useCopyFlinkJob,
  useExportFlinkJobs,
  useImportFlinkJobs,
  useValidateFlinkJobImport,
} from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { normalizeGroupPath } from '@/features/development/lib/job-groups';

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
export type ImportGroupMode = 'PRESERVE' | 'TARGET';

export function useDevelopmentJobTransfer({
  clusterList,
  jobsRefetch,
  setSelectedJobId,
}: {
  clusterList: FlinkRuntimeResponse[];
  jobsRefetch: () => Promise<unknown>;
  setSelectedJobId: (value: number | null) => void;
}) {
  const copyMutation = useCopyFlinkJob();
  const exportMutation = useExportFlinkJobs();
  const validateImportMutation = useValidateFlinkJobImport();
  const importMutation = useImportFlinkJobs();
  const [copySource, setCopySource] = useState<FlinkJobResponse | null>(null);
  const [copyDraft, setCopyDraft] = useState<FlinkJobCopyRequest>({});
  const [importOpen, setImportOpen] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [importDocument, setImportDocument] = useState<FlinkJobExportDocument | null>(null);
  const [importSourceDocument, setImportSourceDocument] = useState<FlinkJobExportDocument | null>(null);
  const [importValidation, setImportValidation] = useState<FlinkJobImportValidationResponse | null>(null);
  const [importError, setImportError] = useState('');
  const [importGroupMode, setImportGroupModeState] = useState<ImportGroupMode>('TARGET');
  const [importTargetGroup, setImportTargetGroupState] = useState('');

  function openCopy(job: FlinkJobResponse) {
    setCopySource(job);
    setCopyDraft({
      jobName: `${job.jobName || 'job'}-copy`,
      jobGroup: job.jobGroup ?? '',
      clusterId: job.clusterId,
    });
  }

  async function submitCopy() {
    if (!copySource?.id) return;
    if (!copyDraft.jobName?.trim()) {
      toast.error('作业名称不能为空');
      return;
    }
    try {
      const copied = await copyMutation.mutateAsync({
        id: copySource.id,
        data: { ...copyDraft, jobName: copyDraft.jobName.trim() },
      });
      await jobsRefetch();
      setCopySource(null);
      if (copied.id) setSelectedJobId(copied.id);
      toast.success(`作业「${copied.jobName ?? copyDraft.jobName}」已复制`);
    } catch (error) {
      toast.error(getErrorMessage(error, '复制作业失败'));
    }
  }

  async function exportJobs(rows: FlinkJobResponse[]) {
    const ids = rows.map((job) => job.id).filter((id): id is number => Boolean(id));
    if (!ids.length) return;
    try {
      const document = await exportMutation.mutateAsync({ data: { ids } });
      const baseName = rows.length === 1 ? sanitizeFileName(rows[0]?.jobName || 'job') : `jobs-${rows.length}`;
      downloadJson(document, `rayflow-${baseName}.json`);
      toast.success(rows.length === 1
        ? '作业定义已导出（不含运行与版本历史）'
        : `已导出 ${rows.length} 个作业定义（不含运行与版本历史）`);
    } catch (error) {
      toast.error(getErrorMessage(error, '导出作业失败'));
    }
  }

  function openImport() {
    setImportOpen(true);
    setImportFileName('');
    setImportDocument(null);
    setImportSourceDocument(null);
    setImportValidation(null);
    setImportError('');
    setImportGroupModeState('TARGET');
    setImportTargetGroupState('');
  }

  async function validateImportDocument(
    source: FlinkJobExportDocument,
    mode: ImportGroupMode,
    targetGroup: string,
  ) {
    const document = applyImportPlacement(source, mode, targetGroup);
    setImportDocument(document);
    setImportValidation(null);
    setImportError('');
    try {
      const validation = await validateImportMutation.mutateAsync({ data: { document } });
      setImportValidation(validation);
    } catch (error) {
      setImportError(getErrorMessage(error, '导入预检失败'));
    }
  }

  async function selectImportFile(file?: File) {
    setImportError('');
    setImportDocument(null);
    setImportSourceDocument(null);
    setImportValidation(null);
    setImportFileName(file?.name ?? '');
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setImportError('文件不能超过 2 MB');
      return;
    }
    try {
      const parsed = JSON.parse(await file.text()) as FlinkJobExportDocument;
      setImportSourceDocument(parsed);
      await validateImportDocument(parsed, importGroupMode, importTargetGroup);
    } catch (error) {
      setImportError(getErrorMessage(error, 'JSON 文件格式不正确'));
    }
  }

  async function setImportGroupMode(mode: ImportGroupMode) {
    setImportGroupModeState(mode);
    if (importSourceDocument) {
      await validateImportDocument(importSourceDocument, mode, importTargetGroup);
    }
  }

  async function setImportTargetGroup(value: string) {
    const normalized = normalizeGroupPath(value);
    setImportTargetGroupState(normalized);
    if (importSourceDocument) {
      await validateImportDocument(importSourceDocument, importGroupMode, normalized);
    }
  }

  async function submitImport() {
    if (!importDocument || !importValidation?.valid) return;
    try {
      const result = await importMutation.mutateAsync({ data: { document: importDocument } });
      await jobsRefetch();
      setImportOpen(false);
      const firstJobId = result.jobs?.[0]?.id;
      if (firstJobId) setSelectedJobId(firstJobId);
      toast.success(`已导入 ${result.importedCount ?? result.jobs?.length ?? 0} 个作业`);
    } catch (error) {
      toast.error(getErrorMessage(error, '导入作业失败'));
    }
  }

  return {
    clusterList,
    copyDraft,
    copyOpen: Boolean(copySource),
    copyPending: copyMutation.isPending,
    copySource,
    exportJobs,
    exportPending: exportMutation.isPending,
    importError,
    importFileName,
    importGroupMode,
    importOpen,
    importPending: importMutation.isPending,
    importTargetGroup,
    importValidation,
    openCopy,
    openImport,
    selectImportFile,
    setCopyDraft,
    setCopyOpen: (open: boolean) => !open && setCopySource(null),
    setImportOpen,
    setImportGroupMode,
    setImportTargetGroup,
    submitCopy,
    submitImport,
    validateImportPending: validateImportMutation.isPending,
  };
}

export function applyImportPlacement(
  document: FlinkJobExportDocument,
  mode: ImportGroupMode,
  targetGroup: string,
): FlinkJobExportDocument {
  if (mode === 'PRESERVE') return document;
  const jobGroup = normalizeGroupPath(targetGroup);
  return {
    ...document,
    jobs: document.jobs.map((job) => ({ ...job, jobGroup })),
  };
}

function sanitizeFileName(value: string) {
  return value.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'job';
}

function downloadJson(document: FlinkJobExportDocument, fileName: string) {
  const blob = new Blob([`${JSON.stringify(document, null, 2)}\n`], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = window.document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}
