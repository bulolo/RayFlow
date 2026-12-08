'use client';

import { useRef, useState } from 'react';
import { toast } from '@/lib/toast';
import {
  type FlinkRuntimeResponse,
  type JobCopyRequest,
  type JobExportDocument,
  type JobImportValidationResponse,
  type JobResponse,
  type NotificationChannelResponse,
  type ServerConnectionResponse,
  type DataSourceConnectionResponse,
  type DataSourceReference,
  type JobDefinition,
  useCopyJob,
  useExportJobs,
  useImportJobs,
  useValidateJobImport,
} from '@/shared/api';
import { useWorkspaceDataSources, useWorkspaceServerConnections } from '@/shared/api/use-workspace-connections';
import { downloadBlob } from '@/shared/browser/download';
import { getErrorMessage } from '@/lib/error-message';
import { normalizeGroupPath } from '@/features/development/lib/job-groups';
import { useDevelopmentNotificationChannels } from '@/features/development/hooks/use-development-options';
import { jobNameError } from '@/features/development/lib/job-name';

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
  const copyMutation = useCopyJob();
  const exportMutation = useExportJobs();
  const validateImportMutation = useValidateJobImport();
  const importMutation = useImportJobs();
  const [copySource, setCopySource] = useState<JobResponse | null>(null);
  const [copyDraft, setCopyDraft] = useState<JobCopyRequest>({});
  const [importOpen, setImportOpen] = useState(false);
  const [importSourceDocument, setImportSourceDocument] = useState<JobExportDocument | null>(null);
  const notificationChannels = useDevelopmentNotificationChannels(importOpen);
  const needsServerMapping = Boolean(importSourceDocument?.jobs.some((job) => job.jobType === 'SHELL'));
  const serverConnectionsQuery = useWorkspaceServerConnections(importOpen && needsServerMapping);
  const dataSources = useWorkspaceDataSources(importOpen);
  const [importFileName, setImportFileName] = useState('');
  const [importDocument, setImportDocument] = useState<JobExportDocument | null>(null);
  const [importValidation, setImportValidation] = useState<JobImportValidationResponse | null>(null);
  const [importError, setImportError] = useState('');
  const [importGroupMode, setImportGroupModeState] = useState<ImportGroupMode>('PRESERVE');
  const [importTargetGroup, setImportTargetGroupState] = useState('');
  const [importRuntimeMappings, setImportRuntimeMappings] = useState<Record<string, number>>({});
  const [importAlertMappings, setImportAlertMappings] = useState<Record<string, number>>({});
  const [importDatabaseMappings, setImportDatabaseMappings] = useState<Record<string, number>>({});
  const [importServerMappings, setImportServerMappings] = useState<Record<string, number>>({});
  const importValidationRequestId = useRef(0);
  const alertChannels = notificationChannels.data ?? [];

  function openCopy(job: JobResponse) {
    setCopySource(job);
    setCopyDraft({
      jobName: `${job.jobName || 'job'}-copy`,
      jobGroup: job.jobGroup ?? '',
      jobTags: job.jobTags ?? '',
    });
  }

  async function submitCopy() {
    if (!copySource?.id) return;
    const copyJobNameError = jobNameError(copyDraft.jobName);
    if (copyJobNameError) {
      toast.error(copyJobNameError);
      return;
    }
    try {
      const copied = await copyMutation.mutateAsync({
        id: copySource.id,
        data: { ...copyDraft, jobName: (copyDraft.jobName ?? '').trim() },
      });
      await jobsRefetch();
      setCopySource(null);
      if (copied.id) setSelectedJobId(copied.id);
      toast.success(`作业「${copied.jobName ?? copyDraft.jobName}」已复制`);
    } catch (error) {
      toast.error(getErrorMessage(error, '复制作业失败'));
    }
  }

  async function exportJobs(rows: JobResponse[]) {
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
    setImportGroupModeState('PRESERVE');
    setImportTargetGroupState('');
    setImportRuntimeMappings({});
    setImportAlertMappings({});
    setImportDatabaseMappings({});
    setImportServerMappings({});
    importValidationRequestId.current += 1;
  }

  async function validateImportDocument(
    source: JobExportDocument,
    mode: ImportGroupMode,
    targetGroup: string,
    runtimeMappings: Record<string, number>,
    alertMappings: Record<string, number>,
    databaseMappings: Record<string, number>,
    serverMappings: Record<string, number>,
  ) {
    const document = applyImportServerMappings(applyImportAlertMappings(
      applyImportDatabaseMappings(
        applyImportRuntimeMappings(
          applyImportPlacement(source, mode, targetGroup),
          runtimeMappings,
          clusterList,
        ),
        databaseMappings,
        dataSources.data ?? [],
      ),
      alertMappings,
      alertChannels,
    ), serverMappings, serverConnectionsQuery.data ?? []);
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
    setImportDatabaseMappings({});
    setImportServerMappings({});
    importValidationRequestId.current += 1;
    setImportFileName(file?.name ?? '');
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setImportError('文件不能超过 2 MB');
      return;
    }
    try {
      const parsed = JSON.parse(await file.text()) as JobExportDocument;
      setImportSourceDocument(parsed);
      await validateImportDocument(parsed, importGroupMode, importTargetGroup, {}, {}, {}, {});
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
        importDatabaseMappings,
        importServerMappings,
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
        importDatabaseMappings,
        importServerMappings,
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
        importDatabaseMappings,
        importServerMappings,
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
        importDatabaseMappings,
        importServerMappings,
      );
    }
  }

  async function setImportDatabaseMapping(sourceConnectionName: string, connectionId?: number) {
    const nextMappings = { ...importDatabaseMappings };
    if (connectionId) nextMappings[sourceConnectionName] = connectionId;
    else delete nextMappings[sourceConnectionName];
    setImportDatabaseMappings(nextMappings);
    if (importSourceDocument) {
      await validateImportDocument(
        importSourceDocument,
        importGroupMode,
        importTargetGroup,
        importRuntimeMappings,
        importAlertMappings,
        nextMappings,
        importServerMappings,
      );
    }
  }

  async function setImportServerMapping(sourceConnectionName: string, connectionId?: number) {
    const nextMappings = { ...importServerMappings };
    if (connectionId) nextMappings[sourceConnectionName] = connectionId;
    else delete nextMappings[sourceConnectionName];
    setImportServerMappings(nextMappings);
    if (importSourceDocument) {
      await validateImportDocument(
        importSourceDocument,
        importGroupMode,
        importTargetGroup,
        importRuntimeMappings,
        importAlertMappings,
        importDatabaseMappings,
        nextMappings,
      );
    }
  }

  const importRuntimeNames = unresolvedRuntimeNames(importSourceDocument, clusterList, importRuntimeMappings);
  const importAlertNames = unresolvedAlertNames(importSourceDocument, alertChannels, importAlertMappings);
  const databaseConnections = dataSources.data ?? [];
  const importDatabaseReferences = unresolvedDatabaseReferences(importSourceDocument, databaseConnections, importDatabaseMappings);
  const serverConnections = serverConnectionsQuery.data ?? [];
  const importServerNames = importServerNamesFromDocument(importSourceDocument, importServerMappings);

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
    importServerMappings,
    importDatabaseMappings,
    importDatabaseReferences,
    importServerNames,
    serverConnections,
    databaseConnections,
    importAlertNames,
    importRuntimeMappings,
    importRuntimeNames,
    importSourceDocument,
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
    setImportServerMapping,
    setImportDatabaseMapping,
    setImportRuntimeMapping,
    setImportTargetGroup,
    submitCopy,
    submitImport,
    validateImportPending: validateImportMutation.isPending,
  };
}

function importServerNamesFromDocument(
  document: JobExportDocument | null,
  mappings: Record<string, number>,
) {
  const names = document?.jobs
    .map((job) => job.server)
    .filter((server) => server?.name)
    .map((server) => server?.name)
    .filter((name): name is string => Boolean(name)) ?? [];
  return Array.from(new Set([...Object.keys(mappings), ...names]));
}

export function applyImportServerMappings(
  document: JobExportDocument,
  mappings: Record<string, number>,
  connections: ServerConnectionResponse[],
): JobExportDocument {
  if (!Object.keys(mappings).length) return document;
  const connectionById = new Map(connections.map((connection) => [connection.id, connection]));
  return {
    ...document,
    jobs: document.jobs.map((job) => {
      const sourceName = job.server?.name;
      const target = sourceName ? connectionById.get(mappings[sourceName]) : undefined;
      return target?.connectionName
        ? { ...job, server: { name: target.connectionName } }
        : job;
    }),
  };
}

function databaseImportReference(job: JobDefinition): DataSourceReference | undefined {
  if (job.dataSource?.engine && job.dataSource.name) return job.dataSource;
  if (job.starRocks?.name) return { engine: 'STARROCKS', name: job.starRocks.name };
}

export function databaseImportKey(reference: DataSourceReference) {
  return `${reference.engine}:${reference.name}`;
}

function unresolvedDatabaseReferences(
  document: JobExportDocument | null,
  connections: DataSourceConnectionResponse[],
  mappings: Record<string, number>,
) {
  const references = new Map<string, DataSourceReference>();
  for (const job of document?.jobs ?? []) {
    const reference = databaseImportReference(job);
    if (!reference) continue;
    const key = databaseImportKey(reference);
    if (mappings[key] || !connections.some((connection) => connection.engine === reference.engine
      && connection.connectionName === reference.name
      && (connection.engine === 'STARROCKS' || connection.status !== 'INACTIVE'))) {
      references.set(key, reference);
    }
  }
  return [...references.values()];
}

function unresolvedRuntimeNames(
  document: JobExportDocument | null,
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
  document: JobExportDocument | null,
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
  document: JobExportDocument,
  mode: ImportGroupMode,
  targetGroup: string,
): JobExportDocument {
  if (mode === 'PRESERVE') return document;
  const jobGroup = normalizeGroupPath(targetGroup);
  return {
    ...document,
    jobs: document.jobs.map((job) => ({ ...job, jobGroup })),
  };
}

export function applyImportRuntimeMappings(
  document: JobExportDocument,
  mappings: Record<string, number>,
  runtimes: FlinkRuntimeResponse[],
): JobExportDocument {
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
  document: JobExportDocument,
  mappings: Record<string, number>,
  channels: NotificationChannelResponse[],
): JobExportDocument {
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

export function applyImportDatabaseMappings(
  document: JobExportDocument,
  mappings: Record<string, number>,
  connections: DataSourceConnectionResponse[],
): JobExportDocument {
  if (!Object.keys(mappings).length) return document;
  return {
    ...document,
    jobs: document.jobs.map((job) => {
      const reference = databaseImportReference(job);
      if (!reference) return job;
      const id = mappings[databaseImportKey(reference)];
      const target = connections.find((connection) => connection.engine === reference.engine && connection.id === id
        && (connection.engine === 'STARROCKS' || connection.status !== 'INACTIVE'));
      if (!target?.connectionName) return job;
      return job.dataSource
        ? { ...job, dataSource: { ...job.dataSource, name: target.connectionName } }
        : { ...job, starRocks: { name: target.connectionName } };
    }),
  };
}

function sanitizeFileName(value: string) {
  return value.trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'job';
}

function downloadJson(document: JobExportDocument, fileName: string) {
  const blob = new Blob([`${JSON.stringify(document, null, 2)}\n`], { type: 'application/json;charset=utf-8' });
  downloadBlob(blob, fileName);
}
