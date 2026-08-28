'use client';

import { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  type FlinkRuntimeResponse,
  type FlinkJobCopyRequest,
  type FlinkJobExportDocument,
  type FlinkJobImportValidationResponse,
  type FlinkJobResponse,
  type NotificationChannelResponse,
  useCopyFlinkJob,
  useExportFlinkJobs,
  useImportFlinkJobs,
  useValidateFlinkJobImport,
} from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { normalizeGroupPath } from '@/features/development/lib/job-groups';
import { useDevelopmentNotificationChannels } from '@/features/development/hooks/use-development-options';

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
  const notificationChannels = useDevelopmentNotificationChannels(importOpen);
  const [importFileName, setImportFileName] = useState('');
  const [importDocument, setImportDocument] = useState<FlinkJobExportDocument | null>(null);
  const [importSourceDocument, setImportSourceDocument] = useState<FlinkJobExportDocument | null>(null);
  const [importValidation, setImportValidation] = useState<FlinkJobImportValidationResponse | null>(null);
  const [importError, setImportError] = useState('');
  const [importGroupMode, setImportGroupModeState] = useState<ImportGroupMode>('TARGET');
  const [importTargetGroup, setImportTargetGroupState] = useState('');
  const [importRuntimeMappings, setImportRuntimeMappings] = useState<Record<string, number>>({});
  const [importAlertMappings, setImportAlertMappings] = useState<Record<string, number>>({});
  const importValidationRequestId = useRef(0);
  const alertChannels = notificationChannels.data ?? [];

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
    setImportRuntimeMappings({});
    setImportAlertMappings({});
    importValidationRequestId.current += 1;
  }

  async function validateImportDocument(
    source: FlinkJobExportDocument,
    mode: ImportGroupMode,
    targetGroup: string,
    runtimeMappings: Record<string, number>,
    alertMappings: Record<string, number>,
  ) {
    const document = applyImportAlertMappings(
      applyImportRuntimeMappings(
        applyImportPlacement(source, mode, targetGroup),
        runtimeMappings,
        clusterList,
      ),
      alertMappings,
      alertChannels,
    );
    const requestId = ++importValidationRequestId.current;
    setImportDocument(document);
    setImportValidation(null);
    setImportError('');
    try {
      const validation = await validateImportMutation.mutateAsync({ data: { document } });
      if (requestId === importValidationRequestId.current) setImportValidation(validation);
    } catch (error) {
      if (requestId === importValidationRequestId.current) {
        setImportError(getErrorMessage(error, '导入预检失败'));
      }
    }
  }

  async function selectImportFile(file?: File) {
    setImportError('');
    setImportDocument(null);
    setImportSourceDocument(null);
    setImportValidation(null);
    setImportRuntimeMappings({});
    setImportAlertMappings({});
    importValidationRequestId.current += 1;
    setImportFileName(file?.name ?? '');
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setImportError('文件不能超过 2 MB');
      return;
    }
    try {
      const parsed = JSON.parse(await file.text()) as FlinkJobExportDocument;
      setImportSourceDocument(parsed);
      await validateImportDocument(parsed, importGroupMode, importTargetGroup, {}, {});
    } catch (error) {
      setImportError(getErrorMessage(error, 'JSON 文件格式不正确'));
    }
  }

  async function setImportGroupMode(mode: ImportGroupMode) {
    setImportGroupModeState(mode);
    if (importSourceDocument) {
      await validateImportDocument(
        importSourceDocument,
        mode,
        importTargetGroup,
        importRuntimeMappings,
        importAlertMappings,
      );
    }
  }

  async function setImportTargetGroup(value: string) {
    const normalized = normalizeGroupPath(value);
    setImportTargetGroupState(normalized);
    if (importSourceDocument) {
      await validateImportDocument(
        importSourceDocument,
        importGroupMode,
        normalized,
        importRuntimeMappings,
        importAlertMappings,
      );
    }
  }

  async function setImportRuntimeMapping(sourceRuntimeName: string, clusterId?: number) {
    const nextMappings = { ...importRuntimeMappings };
    if (clusterId) nextMappings[sourceRuntimeName] = clusterId;
    else delete nextMappings[sourceRuntimeName];
    setImportRuntimeMappings(nextMappings);
    if (importSourceDocument) {
      await validateImportDocument(
        importSourceDocument,
        importGroupMode,
        importTargetGroup,
        nextMappings,
        importAlertMappings,
      );
    }
  }

  async function setImportAlertMapping(sourceChannelName: string, channelId?: number) {
    const nextMappings = { ...importAlertMappings };
    if (channelId) nextMappings[sourceChannelName] = channelId;
    else delete nextMappings[sourceChannelName];
    setImportAlertMappings(nextMappings);
    if (importSourceDocument) {
      await validateImportDocument(
        importSourceDocument,
        importGroupMode,
        importTargetGroup,
        importRuntimeMappings,
        nextMappings,
      );
    }
  }

  const importRuntimeNames = unresolvedRuntimeNames(importSourceDocument, clusterList, importRuntimeMappings);
  const importAlertNames = unresolvedAlertNames(importSourceDocument, alertChannels, importAlertMappings);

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
    alertChannels,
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
    importAlertMappings,
    importAlertNames,
    importRuntimeMappings,
    importRuntimeNames,
    importTargetGroup,
    importValidation,
    openCopy,
    openImport,
    selectImportFile,
    setCopyDraft,
    setCopyOpen: (open: boolean) => !open && setCopySource(null),
    setImportOpen,
    setImportGroupMode,
    setImportAlertMapping,
    setImportRuntimeMapping,
    setImportTargetGroup,
    submitCopy,
    submitImport,
    validateImportPending: validateImportMutation.isPending,
  };
}

function unresolvedRuntimeNames(
  document: FlinkJobExportDocument | null,
  runtimes: FlinkRuntimeResponse[],
  mappings: Record<string, number>,
) {
  const names = document?.jobs
    .map((job) => job.runtime)
    .filter((runtime) => runtime?.name && !runtimes.some((candidate) => (
      candidate.clusterName === runtime.name
      && (!runtime.clusterType || candidate.clusterType?.toLowerCase() === runtime.clusterType.toLowerCase())
      && (!runtime.deploymentMode || candidate.deploymentMode?.toLowerCase() === runtime.deploymentMode.toLowerCase())
    )))
    .map((runtime) => runtime?.name)
    .filter((name): name is string => Boolean(name)) ?? [];
  return Array.from(new Set([...Object.keys(mappings), ...names]));
}

function unresolvedAlertNames(
  document: FlinkJobExportDocument | null,
  channels: NotificationChannelResponse[],
  mappings: Record<string, number>,
) {
  const names = document?.jobs
    .map((job) => job.alertChannel)
    .filter((channel) => channel?.name && !channels.some((candidate) => (
      candidate.name === channel.name
      && (!channel.type || candidate.type?.toLowerCase() === channel.type.toLowerCase())
    )))
    .map((channel) => channel?.name)
    .filter((name): name is string => Boolean(name)) ?? [];
  return Array.from(new Set([...Object.keys(mappings), ...names]));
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

export function applyImportRuntimeMappings(
  document: FlinkJobExportDocument,
  mappings: Record<string, number>,
  runtimes: FlinkRuntimeResponse[],
): FlinkJobExportDocument {
  if (!Object.keys(mappings).length) return document;
  const runtimeById = new Map(runtimes.map((runtime) => [runtime.id, runtime]));
  return {
    ...document,
    jobs: document.jobs.map((job) => {
      const sourceName = job.runtime?.name;
      const target = sourceName ? runtimeById.get(mappings[sourceName]) : undefined;
      if (!target?.clusterName) return job;
      return {
        ...job,
        runtime: {
          name: target.clusterName,
          clusterType: target.clusterType,
          deploymentMode: target.deploymentMode,
        },
      };
    }),
  };
}

export function applyImportAlertMappings(
  document: FlinkJobExportDocument,
  mappings: Record<string, number>,
  channels: NotificationChannelResponse[],
): FlinkJobExportDocument {
  if (!Object.keys(mappings).length) return document;
  const channelById = new Map(channels.map((channel) => [channel.id, channel]));
  return {
    ...document,
    jobs: document.jobs.map((job) => {
      const sourceName = job.alertChannel?.name;
      const target = sourceName ? channelById.get(mappings[sourceName]) : undefined;
      if (!target?.name) return job;
      return {
        ...job,
        alertChannel: { name: target.name, type: target.type },
      };
    }),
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
