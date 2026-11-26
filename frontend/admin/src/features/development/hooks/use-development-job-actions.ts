'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import {
  ApiError,
  getGetJobQueryKey,
  getListJobVersionsQueryKey,
  getListFlinkSavepointsQueryKey,
  getJobVersion,
  listFlinkSavepoints,
  listJobVersions,
  type JobResponse,
  type JobRequest,
  type FlinkSavepointRecordResponse,
  type JobVersionRequest,
  type JobVersionResponse,
  recoverJobRuntime,
  startJob as startPublishedJob,
  startJobAsync,
} from '@/shared/api';
import type { DevelopmentConfirmDialogState } from '@/features/development/types';
import { defaultSql, emptyJobForm } from '@/features/development/lib/job-forms';
import { getSqlRuntimeModeWarning } from '@/features/development/lib/job-command-preview';
import { getErrorMessage } from '@/lib/error-message';
import { isK8sApplicationJob, isK8sSessionJob } from '@/features/development/lib/execution-mode';
import { isActiveJobStatus } from '@/shared/domain/job-labels';
import { jobNameError } from '@/features/development/lib/job-name';
import { extractPaimonSourceTables } from '@/features/development/lib/paimon-startup';

type MutationWithId = {
  mutateAsync: (input: { id: number }) => Promise<unknown>;
};

type CancelJobMutation = {
  isPending: boolean;
  mutateAsync: (input: { id: number; data: { reason?: string } }) => Promise<unknown>;
};

type UpdateJobMutation = {
  mutateAsync: (input: { data: JobRequest; id: number }) => Promise<unknown>;
};

type CreateJobMutation = {
  isPending: boolean;
  mutateAsync: (input: { data: JobRequest }) => Promise<JobResponse>;
};

type StartJobMutation = {
  mutateAsync: (input: { id: number }) => Promise<JobResponse>;
};

type DebugJobMutation = {
  mutateAsync: (input: { id: number }) => Promise<JobResponse>;
};

type PublishJobMutation = {
  isPending: boolean;
  mutateAsync: (input: { data?: JobVersionRequest; id: number }) => Promise<JobVersionResponse>;
};

type DeleteJobMutation = {
  isPending: boolean;
  mutateAsync: (input: { id: number }) => Promise<unknown>;
};

type TriggerSavepointMutation = {
  isPending: boolean;
  mutateAsync: (input: {
    data: {
      cancelJob: boolean;
      targetDirectory?: string;
    };
    id: number;
  }) => Promise<unknown>;
};

type PublishVersionDialog = {
  jobNames: string[];
  publish: (remark: string) => Promise<boolean | void>;
};

type OperatingJobAction = 'run' | 'debug' | 'publish' | 'cancel' | 'savepoint' | 'delete' | 'recover' | boolean;

type DeleteJobOptions = {
  notify?: boolean;
  refetch?: boolean;
};

interface UseDevelopmentJobActionsOptions {
  cancelJob: CancelJobMutation;
  deleteJob: DeleteJobMutation;
  draft: JobRequest;
  firstClusterId?: number;
  jobsRefetch: () => Promise<unknown>;
  onAfterDelete?: (job: JobResponse) => void;
  onDraftSaved?: (jobId: number, savedDraft: JobRequest) => void;
  selectedJob: JobResponse | null;
  selectedJobId: number | null;
  setConfirmDialog: Dispatch<SetStateAction<DevelopmentConfirmDialogState | null>>;
  setSelectedJobId: (value: number | null) => void;
  setSelectedOpsJobIds: Dispatch<SetStateAction<number[]>>;
  forceCancelJob: MutationWithId & { isPending: boolean };
  startJob: StartJobMutation;
  debugJob: DebugJobMutation;
  publishJob: PublishJobMutation;
  createJob: CreateJobMutation;
  triggerSavepoint: TriggerSavepointMutation;
  updateJob: UpdateJobMutation & { isPending: boolean };
}

function withOperatingFlag(
  setOperatingJobIds: Dispatch<SetStateAction<Record<number, OperatingJobAction>>>,
  jobIds: number[],
  value: Exclude<OperatingJobAction, boolean>,
) {
  setOperatingJobIds((prev) => {
    const next = { ...prev };
    for (const jobId of jobIds) {
      next[jobId] = value;
    }
    return next;
  });
}

function clearOperatingFlag(
  setOperatingJobIds: Dispatch<SetStateAction<Record<number, OperatingJobAction>>>,
  jobIds: number[],
) {
  setOperatingJobIds((prev) => {
    const next = { ...prev };
    for (const jobId of jobIds) {
      delete next[jobId];
    }
    return next;
  });
}

function toWritableJobRequest(data: JobRequest): JobRequest {
  const payload = { ...data };
  delete payload.applicationImage;
  return payload;
}

export function canRunPublishedJob(job: JobResponse): boolean {
  const latestImageBuilding = job.latestVersionImagePublishStatus === 'BUILDING';
  return Boolean(job.id)
    && job.jobType !== 'FLINK_UDF'
    && !isActiveJobStatus(job.status)
    && job.publishStatus === 'PUBLISHED'
    && (job.jobType !== 'SHELL' || Boolean(job.serverConnectionId))
    && (!isK8sApplicationJob(job) || (!latestImageBuilding && Boolean(job.applicationImage)));
}

export function runPublishedJobDisabledReason(job: JobResponse) {
  if (job.jobType === 'FLINK_UDF') return 'Flink UDF 不是可运行作业，请在开发编辑器中试运行';
  if (isActiveJobStatus(job.status)) {
    return job.status === 'SUBMITTING' ? '作业正在提交' : '作业正在运行';
  }
  if (job.publishStatus !== 'PUBLISHED') return '请先发布版本';
  if (job.jobType === 'SHELL' && !job.serverConnectionId) return '请先绑定目标服务器并发布版本';
  if (isK8sApplicationJob(job) && (job.latestVersionImagePublishStatus === 'BUILDING' || !job.applicationImage)) {
    return '请等待作业镜像构建完成';
  }
  return '当前无法启动作业';
}

export function useDevelopmentJobActions({
  cancelJob,
  deleteJob,
  draft,
  firstClusterId,
  jobsRefetch,
  onAfterDelete,
  onDraftSaved,
  selectedJob,
  selectedJobId,
  setConfirmDialog,
  setSelectedJobId,
  setSelectedOpsJobIds,
  forceCancelJob,
  startJob,
  debugJob,
  publishJob,
  createJob,
  triggerSavepoint,
  updateJob,
}: UseDevelopmentJobActionsOptions) {
  const queryClient = useQueryClient();
  const [batchSavepointJobs, setBatchSavepointJobs] = useState<JobResponse[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [newJob, setNewJob] = useState<JobRequest>(emptyJobForm());
  const [operatingJobIds, setOperatingJobIds] = useState<Record<number, OperatingJobAction>>({});
  const [savepointJob, setSavepointJob] = useState<JobResponse | null>(null);
  const [savepointTarget, setSavepointTarget] = useState('');
  const [stopJobs, setStopJobs] = useState<JobResponse[]>([]);
  const [stopWithSavepoint, setStopWithSavepoint] = useState(false);
  const [runJob, setRunJob] = useState<JobResponse | null>(null);
  const [runSavepoints, setRunSavepoints] = useState<FlinkSavepointRecordResponse[]>([]);
  const [runSavepointPath, setRunSavepointPath] = useState('');
  const [runPaimonSourceTables, setRunPaimonSourceTables] = useState<string[]>([]);
  const [runPaimonStartupByTable, setRunPaimonStartupByTable] = useState<Record<string, { mode: string; time: string; snapshotId: string }>>({});
  const [runPaimonSourcesLoading, setRunPaimonSourcesLoading] = useState(false);
  const [runPaimonStartupEnabled, setRunPaimonStartupEnabled] = useState(false);
  const [runSavepointsLoading, setRunSavepointsLoading] = useState(false);
  const [runSubmitting, setRunSubmitting] = useState(false);
  const [publishDialog, setPublishDialog] = useState<PublishVersionDialog | null>(null);
  const [publishSubmitting, setPublishSubmitting] = useState(false);

  function closePublishDialog() {
    if (!publishSubmitting) setPublishDialog(null);
  }

  async function confirmPublishVersion(remark: string) {
    if (!publishDialog || publishSubmitting) return;
    setPublishSubmitting(true);
    try {
      const result = await publishDialog.publish(remark);
      if (result !== false) setPublishDialog(null);
    } finally {
      setPublishSubmitting(false);
    }
  }


  async function deleteJobImmediately(job: JobResponse, options: DeleteJobOptions = {}) {
    if (!job.id) return;
    const { notify = true, refetch = true } = options;
    withOperatingFlag(setOperatingJobIds, [job.id], 'delete');
    try {
      await deleteJob.mutateAsync({ id: job.id });
      if (refetch) await jobsRefetch();
      if (selectedJobId === job.id) setSelectedJobId(null);
      onAfterDelete?.(job);
      if (notify) toast.success(`作业「${job.jobName ?? job.id}」已删除`);
    } finally {
      clearOperatingFlag(setOperatingJobIds, [job.id]);
    }
  }

  function openCreateJob(group = '') {
    const clusterId = firstClusterId ? Number(firstClusterId) : undefined;
    setNewJob({
      ...emptyJobForm(clusterId),
      clusterId,
      content: defaultSql,
      jobGroup: group,
    });
    setCreateOpen(true);
  }

  async function handleCreate() {
    const newJobNameError = jobNameError(newJob.jobName);
    if (newJobNameError) {
      toast.error(newJobNameError);
      return;
    }
    if (!newJob.description?.trim()) {
      toast.error('作业描述不能为空');
      return;
    }
    if (!newJob.jobTags?.split(/[,，]/).some((tag) => tag.trim())) {
      toast.error('请至少填写一个有效标签');
      return;
    }
    if ((newJob.jobType === 'SQL' || newJob.jobType === 'JAR' || newJob.jobType === 'FLINK_UDF') && !newJob.clusterId) {
      toast.error('请选择 Flink 运行时');
      return;
    }
    if (newJob.jobType === 'FLINK_UDF' && (!newJob.mainClass?.trim() || !newJob.udfFunctionName?.trim() || !newJob.content?.trim())) {
      toast.error('请填写 SQL 函数名、Java 类全名和 UDF 源码');
      return;
    }
    if (newJob.jobType === 'STARROCKS_SQL' && !newJob.starrocksConnectionId) {
      toast.error('请选择 StarRocks 连接');
      return;
    }
    if (newJob.jobType === 'SHELL' && !newJob.serverConnectionId) {
      toast.error('请选择目标服务器');
      return;
    }
    if (newJob.jobType === 'SHELL' && !newJob.content?.trim()) {
      toast.error('Shell 脚本不能为空');
      return;
    }
    if (newJob.jobType === 'STARROCKS_SQL' && !newJob.content?.trim()) {
      toast.error('StarRocks SQL 不能为空');
      return;
    }
    const runtimeModeWarning = newJob.jobType === 'SQL'
      ? getSqlRuntimeModeWarning(newJob.content, newJob.runtimeMode)
      : undefined;
    if (runtimeModeWarning) {
      toast.warning(runtimeModeWarning);
      return;
    }
    try {
      const created = await createJob.mutateAsync({ data: toWritableJobRequest(newJob) });
      await jobsRefetch();
      if (created.id) setSelectedJobId(created.id);
      setCreateOpen(false);
      toast.success(`作业「${newJob.jobName}」已创建`);
    } catch (error) {
      toast.error(getErrorMessage(error, '新建作业失败'));
    }
  }

  async function handleSave() {
    if (!selectedJob?.id) {
      toast.error('请先选择作业');
      return false;
    }
    const draftJobNameError = jobNameError(draft.jobName);
    if (draftJobNameError) {
      toast.error(draftJobNameError);
      return false;
    }
    if (draft.jobType === 'SHELL' && !draft.serverConnectionId) {
      toast.error('请选择目标服务器');
      return false;
    }
    if (draft.jobType === 'SHELL' && !draft.content?.trim()) {
      toast.error('Shell 脚本不能为空');
      return false;
    }
    const runtimeModeWarning = draft.jobType === 'SQL'
      ? getSqlRuntimeModeWarning(draft.content, draft.runtimeMode)
      : undefined;
    if (runtimeModeWarning) {
      toast.warning(runtimeModeWarning);
      return false;
    }
    try {
      await updateJob.mutateAsync({ id: selectedJob.id, data: toWritableJobRequest(draft) });
      onDraftSaved?.(selectedJob.id, draft);
      await queryClient.invalidateQueries({ queryKey: getGetJobQueryKey(selectedJob.id), exact: true });
      await jobsRefetch();
      toast.success(selectedJob.status === 'RUNNING' || selectedJob.status === 'SUBMITTING'
        ? `作业「${draft.jobName}」草稿已保存，当前运行实例不受影响`
        : `作业「${draft.jobName}」已保存`);
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, '保存作业失败'));
      return false;
    }
  }

  async function handleRun() {
    if (!selectedJob?.id) return { errorMessage: '请先选择作业', executionId: null };
    if (isK8sApplicationJob(draft)) {
      const errorMessage = 'K8s Application 草稿不能调试运行，请发布镜像后运行正式版本';
      toast.error(errorMessage);
      return { errorMessage, executionId: null };
    }
    const saved = await handleSave();
    if (!saved) return { errorMessage: '保存作业失败', executionId: null };
    try {
      const runningJob = await debugJob.mutateAsync({ id: selectedJob.id });
      await jobsRefetch();
      toast.success(`作业「${draft.jobName}」已开始调试运行草稿`);
      return { errorMessage: null, executionId: runningJob.currentExecutionId ?? null };
    } catch (error) {
      const errorMessage = getErrorMessage(error, '调试运行草稿失败');
      await jobsRefetch();
      toast.error(errorMessage);
      return { errorMessage, executionId: error instanceof ApiError ? error.executionId ?? null : null };
    }
  }

  async function handlePublish(remark?: string) {
    if (!selectedJob?.id) {
      toast.error('请先选择作业');
      return;
    }
    if (typeof remark === 'string') {
      await publishSelectedJob(remark);
      return;
    }
    setPublishDialog({
      jobNames: [draft.jobName || selectedJob.jobName || String(selectedJob.id)],
      publish: publishSelectedJob,
    });
  }

  async function publishSelectedJob(remark: string) {
    if (!selectedJob?.id) {
      toast.error('请先选择作业');
      return false;
    }
    const saved = await handleSave();
    if (!saved) return false;
    try {
      const normalizedRemark = typeof remark === 'string' ? remark.trim() : '';
      const version = await publishJob.mutateAsync({
        id: selectedJob.id,
        data: { remark: normalizedRemark || undefined },
      });
      await queryClient.invalidateQueries({ queryKey: getListJobVersionsQueryKey(selectedJob.id) });
      await queryClient.refetchQueries({ exact: true, queryKey: getListJobVersionsQueryKey(selectedJob.id) });
      await jobsRefetch();
      toast.success(`作业「${draft.jobName || selectedJob.jobName || selectedJob.id}」已发布 ${version.versionName ?? ''}`.trim());
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, '发布作业版本失败'));
      return false;
    }
  }

  async function handleRunJob(job: JobResponse) {
    const jobId = job.id;
    if (!jobId) return;
    if (!canRunPublishedJob(job)) {
      toast.info(runPublishedJobDisabledReason(job));
      return;
    }
    setRunJob(job);
    setRunSavepointPath('');
    setRunPaimonSourceTables([]);
    setRunPaimonStartupByTable({});
    setRunPaimonStartupEnabled(false);
    setRunSavepoints([]);
    const supportsSavepoints = job.jobType === 'SQL' || job.jobType === 'JAR';
    setRunSavepointsLoading(supportsSavepoints);
    setRunPaimonSourcesLoading(job.jobType === 'SQL');
    if (!supportsSavepoints) return;
    const savepointsTask = listFlinkSavepoints(jobId)
      .then((rows) => setRunSavepoints(rows.filter((row) => row.status?.toUpperCase() === 'COMPLETED' && Boolean(row.location))))
      .catch((error) => toast.error(getErrorMessage(error, '加载 Savepoint 列表失败')))
      .finally(() => setRunSavepointsLoading(false));
    const sourcesTask = (async () => {
      if (job.jobType !== 'SQL') return;
      try {
        const versions = await listJobVersions(jobId);
        const latestVersion = versions[0];
        const latestVersionId = latestVersion?.id;
        if (latestVersionId === undefined) throw new Error('找不到已发布版本');
        const versionDetail = await getJobVersion(jobId, latestVersionId);
        const publishedSql = versionDetail.snapshot?.content;
        setRunPaimonSourceTables(extractPaimonSourceTables(publishedSql));
      } catch (error) {
        setRunPaimonSourceTables([]);
        toast.error(getErrorMessage(error, '加载已发布版本的 Paimon 源表失败'));
      }
    })().finally(() => setRunPaimonSourcesLoading(false));
    await Promise.all([savepointsTask, sourcesTask]);
  }

  async function runPublishedJob(job: JobResponse, savepointPath: string, startupByTable: Record<string, { mode: string; time: string; snapshotId: string }>) {
    if (!job.id) return;
    withOperatingFlag(setOperatingJobIds, [job.id], 'run');
    setRunSubmitting(true);
    try {
      const paimonStartupOverrides = [] as Array<{ table: string; mode: string; timestampMillis?: number; snapshotId?: number }>;
      for (const [table, selection] of Object.entries(startupByTable)) {
        if (!selection.mode || selection.mode === 'default') continue;
        const timestampMillis = selection.time ? new Date(selection.time).getTime() : undefined;
        if (selection.mode === 'from-timestamp' && (timestampMillis === undefined || !Number.isFinite(timestampMillis))) {
          toast.error(`${table}：from-timestamp 模式需要有效的起始时间`);
          return;
        }
        const snapshotId = selection.snapshotId.trim() ? Number(selection.snapshotId) : undefined;
        if (['from-snapshot', 'from-snapshot-full'].includes(selection.mode)
          && (!Number.isSafeInteger(snapshotId) || (snapshotId ?? 0) < 1)) {
          toast.error(`${table}：${selection.mode} 模式需要有效的 Snapshot ID`);
          return;
        }
        paimonStartupOverrides.push({
          table,
          mode: selection.mode,
          ...(timestampMillis !== undefined ? { timestampMillis } : {}),
          ...(snapshotId !== undefined ? { snapshotId } : {}),
        });
      }
      const params = savepointPath?.trim()
        ? { savepointPath: savepointPath.trim() }
        : paimonStartupOverrides.length
          ? { paimonStartupOverrides: JSON.stringify(paimonStartupOverrides) }
          : undefined;
      if (isK8sSessionJob(job)) {
        const execution = await startJobAsync(job.id, params);
        await jobsRefetch();
        toast.success(`作业「${job.jobName ?? job.id}」已提交`, {
          description: `执行记录 #${execution.id} 正在后台提交，关闭页面不会中断。`,
        });
      } else {
        await startPublishedJob(job.id, params);
        await jobsRefetch();
        toast.success(`作业「${job.jobName ?? job.id}」已开始运行正式版本`);
      }
      setRunJob(null);
    } catch (error) {
      await jobsRefetch();
      toast.error(getErrorMessage(error, '运行正式版本失败'));
    } finally {
      setRunSubmitting(false);
      clearOperatingFlag(setOperatingJobIds, [job.id]);
    }
  }

  async function handleRunJobSubmit() {
    if (!runJob) return;
    await runPublishedJob(runJob, runSavepointPath, runPaimonStartupEnabled ? runPaimonStartupByTable : {});
  }

  function handleRunSavepointPathChange(value: string) {
    setRunSavepointPath(value);
    if (value) {
      setRunPaimonStartupByTable({});
      setRunPaimonStartupEnabled(false);
    }
  }

  function handleRunPaimonStartupEnabledChange(enabled: boolean) {
    setRunPaimonStartupEnabled(enabled);
    if (enabled) setRunSavepointPath('');
    else setRunPaimonStartupByTable({});
  }

  function handleRunPaimonTableStartupChange(table: string, field: 'mode' | 'time' | 'snapshotId', value: string) {
    setRunPaimonStartupByTable((previous) => ({
      ...previous,
      [table]: {
        ...(previous[table] ?? { mode: '', time: '', snapshotId: '' }),
        [field]: value,
        ...(field === 'mode' ? { time: '', snapshotId: '' } : {}),
      },
    }));
    if (value) setRunSavepointPath('');
  }

  async function handlePublishJob(job: JobResponse, remark?: string): Promise<boolean | void> {
    if (!job.id) return false;
    if (typeof remark !== 'string') {
      setPublishDialog({
        jobNames: [job.jobName || String(job.id)],
        publish: (content) => handlePublishJob(job, content),
      });
      return;
    }
    withOperatingFlag(setOperatingJobIds, [job.id], 'publish');
    try {
      const version = await publishJob.mutateAsync({ id: job.id, data: { remark: remark.trim() || undefined } });
      await queryClient.invalidateQueries({ queryKey: getListJobVersionsQueryKey(job.id) });
      await queryClient.refetchQueries({ exact: true, queryKey: getListJobVersionsQueryKey(job.id) });
      await jobsRefetch();
      toast.success(`作业「${job.jobName ?? job.id}」已发布 ${version.versionName ?? ''}`.trim());
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, '发布作业版本失败'));
      return false;
    } finally {
      clearOperatingFlag(setOperatingJobIds, [job.id]);
    }
  }

  async function handleRecoverRuntimeJob(job: JobResponse, runtimeJobId?: string) {
    const flinkJobId = runtimeJobId?.trim();
    if (!job.id || (isK8sSessionJob(job) && !flinkJobId)) return false;
    withOperatingFlag(setOperatingJobIds, [job.id], 'recover');
    try {
      await recoverJobRuntime(job.id, flinkJobId ? { flinkJobId } : undefined);
      await jobsRefetch();
      toast.success(`作业「${job.jobName ?? job.id}」已恢复运行实例`);
      return true;
    } catch (error) {
      await jobsRefetch();
      toast.error(getErrorMessage(error, '恢复运行实例失败'));
      return false;
    } finally {
      clearOperatingFlag(setOperatingJobIds, [job.id]);
    }
  }

  async function handleBatchPublishJobs(rows: JobResponse[], remark?: string) {
    const publishable = rows.filter(
      (job): job is JobResponse & { id: number } =>
        Boolean(job.id),
    );
    if (!publishable.length) {
      toast.info('没有可发布的作业');
      return;
    }
    if (typeof remark !== 'string') {
      setPublishDialog({
        jobNames: publishable.map((job) => job.jobName || String(job.id)),
        publish: (content) => handleBatchPublishJobs(publishable, content),
      });
      return;
    }
    const jobIds = publishable.map((job) => job.id);
    withOperatingFlag(setOperatingJobIds, jobIds, 'publish');
    const failed: string[] = [];
    try {
      for (const job of publishable) {
        try {
          await publishJob.mutateAsync({ id: job.id, data: { remark: remark.trim() || undefined } });
          await queryClient.invalidateQueries({ queryKey: getListJobVersionsQueryKey(job.id) });
        } catch (error) {
          failed.push(`${job.jobName ?? job.id}：${getErrorMessage(error, '发布失败')}`);
        }
      }
      await Promise.all(jobIds.map((jobId) => queryClient.refetchQueries({ exact: true, queryKey: getListJobVersionsQueryKey(jobId) })));
      setSelectedOpsJobIds([]);
      await jobsRefetch();
      if (failed.length) {
        toast.error(`批量发布完成，成功 ${publishable.length - failed.length} 个，失败 ${failed.length} 个`, {
          description: failed.slice(0, 3).join('；'),
        });
        return;
      }
      toast.success(`已发布 ${publishable.length} 个作业版本`);
    } finally {
      clearOperatingFlag(setOperatingJobIds, jobIds);
    }
  }

  function handleBatchDeleteJobs(rows: JobResponse[]) {
    const deletable = rows.filter((job): job is JobResponse & { id: number } => (
      Boolean(job.id) && !isActiveJobStatus(job.status) && !operatingJobIds[job.id!]
    ));
    if (!deletable.length) {
      toast.info('没有可删除的作业');
      return;
    }
    setConfirmDialog({
      title: '批量删除作业',
      description: `确认永久删除选中的 ${deletable.length} 个作业？将清理作业版本、执行历史、Savepoint 记录、专属 K8s Application 资源及未被其他作业版本引用的镜像。共享 JAR、连接和 Savepoint 外部文件会保留；运行中、被工作流引用或镜像构建中的作业无法删除。`,
      submitLabel: '永久删除作业',
      onConfirm: async () => {
        const results = await Promise.allSettled(deletable.map((job) => deleteJobImmediately(job, { notify: false, refetch: false })));
        const failed = deletable.filter((_, index) => results[index].status === 'rejected');
        await jobsRefetch();
        setSelectedOpsJobIds(failed.map((job) => job.id));
        setConfirmDialog(null);
        if (failed.length) {
          const firstFailure = results.find((result) => result.status === 'rejected');
          toast.error(`批量删除完成，成功 ${deletable.length - failed.length} 个，失败 ${failed.length} 个`, {
            description: firstFailure?.status === 'rejected' ? getErrorMessage(firstFailure.reason, '删除失败') : undefined,
          });
        } else {
          toast.success(`已删除 ${deletable.length} 个作业`);
        }
      },
    });
  }

  async function handleBatchRunJobs(rows: JobResponse[]) {
    const runnable = rows.filter(canRunPublishedJob);
    if (!runnable.length) {
      toast.info('没有可运行的已发布作业');
      return;
    }
    const commandJobs = runnable.filter((job) => job.jobType === 'STARROCKS_SQL' && job.starrocksStatementType === 'COMMAND');
    setConfirmDialog({
      title: '批量运行作业',
      description: `确认运行 ${runnable.length} 个已发布作业？${commandJobs.length
        ? `其中 ${commandJobs.length} 个 StarRocks SQL 作业会直接执行数据变更：${commandJobs.map((job) => job.jobName ?? job.id).join('、')}。`
        : '将按各作业已发布的版本启动。'}`,
      submitLabel: commandJobs.length ? '确认运行并变更数据' : '确认运行',
      onConfirm: async () => executeBatchRunJobs(runnable),
    });
  }

  async function executeBatchRunJobs(runnable: JobResponse[]) {
    const results = await Promise.allSettled(runnable.map(async (job) => {
      if (!job.id) throw new Error('作业 ID 为空');
      if (isK8sSessionJob(job)) {
        await startJobAsync(job.id);
      } else {
        await startJob.mutateAsync({ id: job.id });
      }
    }));
    const failed = runnable.filter((_, index) => results[index].status === 'rejected');
    const succeeded = runnable.length - failed.length;
    setSelectedOpsJobIds(failed.map((job) => job.id).filter((id): id is number => Boolean(id)));
    await jobsRefetch();
    setConfirmDialog(null);
    if (failed.length) {
      const firstFailure = results.find((result) => result.status === 'rejected');
      toast.error(`批量启动完成，成功 ${succeeded} 个，失败 ${failed.length} 个`, {
        description: firstFailure?.status === 'rejected' ? getErrorMessage(firstFailure.reason, '启动失败') : undefined,
      });
      return;
    }
    toast.success(`已运行 ${succeeded} 个正式版本`);
  }

  async function handleDelete(job: JobResponse) {
    if (!job.id) return;
    setConfirmDialog({
      title: `删除${job.jobType === 'STARROCKS_SQL' ? ' StarRocks SQL' : job.jobType === 'SHELL' ? ' Shell' : ' Flink'} 作业`,
      description: `确认永久删除「${job.jobName ?? job.id}」？将清理作业版本、执行历史、Savepoint 记录、专属 K8s Application 资源及未被其他作业版本引用的镜像。共享 JAR、连接和 Savepoint 外部文件会保留；运行中、被工作流引用或镜像构建中的作业无法删除。`,
      submitLabel: '永久删除作业',
      onConfirm: async () => {
        try {
          await deleteJobImmediately(job);
          setConfirmDialog(null);
        } catch (error) {
          toast.error(getErrorMessage(error, '删除作业失败'));
        }
      },
    });
  }

  async function handleCancel() {
    if (selectedJob) openStopJob(selectedJob);
  }

  async function handleCancelJob(job: JobResponse) {
    openStopJob(job);
  }

  function openStopJob(job: JobResponse) {
    if (!job.id) return;
    setStopWithSavepoint(false);
    setStopJobs([job]);
  }

  async function handleStopJobSubmit(reason = '') {
    const targetJobs = stopJobs.filter((job): job is JobResponse & { id: number } => Boolean(job.id));
    const jobIds = targetJobs.map((job) => job.id);
    if (!jobIds.length) return;
    withOperatingFlag(setOperatingJobIds, jobIds, stopWithSavepoint ? 'savepoint' : 'cancel');
    try {
      const results = await Promise.allSettled(targetJobs.map((job) => stopWithSavepoint
        ? triggerSavepoint.mutateAsync({ id: job.id, data: { cancelJob: true } })
        : cancelJob.mutateAsync({ id: job.id, data: { reason: reason.trim() || undefined } })));
      const failedJobs = targetJobs.filter((_, index) => results[index].status === 'rejected');
      const succeededJobs = targetJobs.filter((_, index) => results[index].status === 'fulfilled');
      if (stopWithSavepoint) {
        await Promise.all(succeededJobs.map((job) => queryClient.invalidateQueries({ queryKey: getListFlinkSavepointsQueryKey(job.id) })));
      }
      await jobsRefetch();
      if (failedJobs.length) {
        setStopJobs(failedJobs);
        setSelectedOpsJobIds(failedJobs.map((job) => job.id));
        const firstFailure = results.find((result) => result.status === 'rejected');
        toast.error(`操作完成，成功 ${succeededJobs.length} 个，失败 ${failedJobs.length} 个`, {
          description: firstFailure?.status === 'rejected'
            ? getErrorMessage(firstFailure.reason, stopWithSavepoint ? '触发 Savepoint 并停止失败' : '停止作业失败')
            : undefined,
        });
        return;
      }
      setStopJobs([]);
      setSelectedOpsJobIds([]);
      toast.success(stopWithSavepoint
        ? (jobIds.length > 1 ? `${jobIds.length} 个作业正在生成 Savepoint，完成后将自动停止` : `作业「${targetJobs[0].jobName ?? jobIds[0]}」正在生成 Savepoint，完成后将自动停止`)
        : (jobIds.length > 1 ? `已停止 ${jobIds.length} 个作业` : `作业「${targetJobs[0].jobName ?? jobIds[0]}」已停止`));
    } finally {
      clearOperatingFlag(setOperatingJobIds, jobIds);
    }
  }

  async function handleForceCancelJob(job: JobResponse) {
    const jobId = job.id;
    if (!jobId) return;
    const description = job.jobType === 'STARROCKS_SQL'
      ? `确认强制停止「${job.jobName ?? jobId}」？系统会请求取消当前 StarRocks SQL，并清理 RayFlow 内的运行状态和执行记录。仅在普通停止未能结束任务时使用。`
      : job.jobType === 'SHELL'
        ? `确认强制停止「${job.jobName ?? jobId}」？系统会请求取消远程 Shell 命令，并清理 RayFlow 内的运行状态和执行记录。仅在普通停止未能结束任务时使用。`
        : `确认强制停止「${job.jobName ?? jobId}」？此操作不会再请求远端 Flink，只会清理 RayFlow 内的运行状态和当前执行记录。仅在远端任务已不存在或无法取消时使用。`;
    setConfirmDialog({
      title: `强制停止${job.jobType === 'STARROCKS_SQL' ? ' StarRocks SQL' : job.jobType === 'SHELL' ? ' Shell' : ' Flink'} 作业`,
      description,
      submitLabel: '强制停止',
      onConfirm: async () => {
        withOperatingFlag(setOperatingJobIds, [jobId], 'cancel');
        try {
          await forceCancelJob.mutateAsync({ id: jobId });
          await jobsRefetch();
          toast.success(`作业「${job.jobName ?? jobId}」已强制停止`);
          setConfirmDialog(null);
        } catch (error) {
          toast.error(getErrorMessage(error, '强制停止作业失败'));
        } finally {
          clearOperatingFlag(setOperatingJobIds, [jobId]);
        }
      },
    });
  }

  function handleBatchCancelJobs(rows: JobResponse[]) {
    const activeRows = rows.filter((job) => job.id && isActiveJobStatus(job.status));
    if (!activeRows.length) return;
    setStopWithSavepoint(false);
    setStopJobs(activeRows);
  }

  function openBatchSavepoint(rows: JobResponse[]) {
    const runningRows = rows.filter((job) => job.id && job.status === 'RUNNING');
    if (!runningRows.length) return;
    setBatchSavepointJobs(runningRows);
    setSavepointJob(null);
    setSavepointTarget('');
  }

  function openJobSavepoint(job: JobResponse) {
    setBatchSavepointJobs([]);
    setSavepointJob(job);
  }

  function closeSavepointDialog() {
    setSavepointJob(null);
    setBatchSavepointJobs([]);
  }

  async function handleTriggerSavepoint() {
    const targetJobs = (batchSavepointJobs.length ? batchSavepointJobs : savepointJob ? [savepointJob] : []).filter(
      (job): job is JobResponse & { id: number } => Boolean(job.id),
    );
    if (!targetJobs.length) return;
    withOperatingFlag(
      setOperatingJobIds,
      targetJobs.map((job) => job.id),
      'savepoint',
    );
    try {
      await Promise.all(
        targetJobs.map((job) =>
          triggerSavepoint.mutateAsync({
            id: job.id,
            data: {
              targetDirectory: savepointTarget.trim() || undefined,
              cancelJob: false,
            },
          }),
        ),
      );
      closeSavepointDialog();
      setSelectedOpsJobIds([]);
      setSavepointTarget('');
      await Promise.all(targetJobs.map((job) => queryClient.invalidateQueries({ queryKey: getListFlinkSavepointsQueryKey(job.id) })));
      await jobsRefetch();
      toast.success(targetJobs.length > 1 ? `已触发 ${targetJobs.length} 个 Savepoint` : 'Savepoint 触发成功');
    } catch (error) {
      toast.error(getErrorMessage(error, '触发 Savepoint 失败'));
    } finally {
      clearOperatingFlag(
        setOperatingJobIds,
        targetJobs.map((job) => job.id),
      );
    }
  }

  function handleEditJob(job: JobResponse, onViewModeChange: (mode: 'develop') => void) {
    onViewModeChange('develop');
    if (job.id) setSelectedJobId(job.id);
  }

  return {
    publishDialog,
    publishSubmitting,
    closePublishDialog,
    confirmPublishVersion,
    batchSavepointJobs,
    createOpen,
    handleBatchCancelJobs,
    handleBatchDeleteJobs,
    handleBatchRunJobs,
    handleCancel,
    handleCancelJob,
    handleForceCancelJob,
    handleCreate,
    deleteJobImmediately,
    handleDelete,
    handleEditJob,
    handleRun,
    handleRunJob,
    handleRunJobSubmit,
    handleStopJobSubmit,
    handlePublish,
    handleBatchPublishJobs,
    handlePublishJob,
    handleRecoverRuntimeJob,
    handleSave,
    handleTriggerSavepoint,
    newJob,
    openBatchSavepoint,
    openCreateJob,
    openJobSavepoint,
    operatingJobIds,
    runJob,
    runSavepointPath,
    runPaimonSourceTables,
    runPaimonStartupByTable,
    runPaimonSourcesLoading,
    runPaimonStartupEnabled,
    runSavepoints,
    runSavepointsLoading,
    runSubmitting,
    savepointJob,
    savepointTarget,
    setCreateOpen,
    setNewJob,
    setSavepointTarget,
    setRunJob,
    handleRunPaimonTableStartupChange,
    handleRunPaimonStartupEnabledChange,
    handleRunSavepointPathChange,
    setStopJobs,
    setStopWithSavepoint,
    stopJobs,
    stopWithSavepoint,
    closeSavepointDialog,
    submitPending: createJob.isPending,
    publishPending: publishJob.isPending,
    triggerSavepointPending: triggerSavepoint.isPending,
    updatePending: updateJob.isPending,
  };
}
