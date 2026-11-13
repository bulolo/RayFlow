'use client';

import { JobAlertRecipientsField } from './job-alert-recipients-field';
import { Copy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import {
  type FlinkRuntimeResponse,
  type JobResponse,
  type JobRequest,
  type FlinkSavepointRecordResponse,
  type JobTemplateResponse,
  listServerConnections,
  getListServerConnectionsQueryKey,
} from '@/shared/api';
import { useDevelopmentJobTemplates, useDevelopmentNotificationChannels, useDevelopmentStarRocksConnections } from '@/features/development/hooks/use-development-options';
import { applyTemplateContent, templateMatchesJobType } from '@/features/development/lib/job-templates';
import { ConfirmModal, Field, Modal, SelectField, Textarea } from '@/components/ui';
import type { DevelopmentConfirmDialogState } from '@/features/development/types';
import { useAuthStore } from '@/stores/auth-store';
import { buildSubmitTypeOptions, isK8sApplicationJob, isRuntimeAvailableForExecutionMode, normalizeSubmitType } from '@/features/development/lib/execution-mode';
import { FLINK_JOB_ALERT_RULE_OPTIONS } from '@/features/development/lib/job-alerts';
import { jobNameError } from '@/features/development/lib/job-name';
import { cn } from '@/lib/utils';
import { formatBackendUtcDateTime } from '@/lib/date';

function getTemplateKey(template: JobTemplateResponse) {
  return String(template.id ?? `${template.templateCategory ?? ''}-${template.templateName ?? ''}`);
}

export function DevelopmentModals({
  batchSavepointJobs,
  cancelDeletePending,
  clusterList,
  confirmDialog,
  createGroupOpen,
  createOpen,
  deletePending,
  editGroupName,
  editGroupOpen,
  editGroupParent,
  editingGroupPath,
  groupOptions,
  newGroupName,
  newGroupParent,
  newJob,
  renameJobName,
  renameJobOpen,
  onConfirmDialogOpenChange,
  onConfirmDialogSubmit,
  onCreateGroup,
  onCreateJob,
  onEditGroup,
  onEditGroupNameChange,
  onEditGroupOpenChange,
  onEditGroupParentChange,
  onNewGroupNameChange,
  onNewGroupOpenChange,
  onNewGroupParentChange,
  onNewJobChange,
  onNewJobOpenChange,
  onRenameJobNameChange,
  onRenameJobOpenChange,
  onRenameJobSubmit,
  onSavepointOpenChange,
  onSavepointSubmit,
  onSavepointTargetChange,
  onRunJobOpenChange,
  onRunJobSubmit,
  onRunPaimonTableStartupChange,
  onRunPaimonStartupEnabledChange,
  onRunSavepointPathChange,
  onStopJobOpenChange,
  onStopJobSubmit,
  onStopWithSavepointChange,
  runJob,
  runPaimonSourceTables,
  runPaimonStartupByTable,
  runPaimonSourcesLoading,
  runPaimonStartupEnabled,
  runSavepointPath,
  runSavepoints,
  runSavepointsLoading,
  runSubmitting,
  savepointJob,
  savepointTarget,
  stopJobs,
  stopWithSavepoint,
  submitPending,
  triggerSavepointPending,
  updatePending,
}: {
  batchSavepointJobs: JobResponse[];
  cancelDeletePending: boolean;
  clusterList: FlinkRuntimeResponse[];
  confirmDialog: DevelopmentConfirmDialogState | null;
  createGroupOpen: boolean;
  createOpen: boolean;
  deletePending: boolean;
  editGroupName: string;
  editGroupOpen: boolean;
  editGroupParent: string;
  editingGroupPath: string;
  groupOptions: string[];
  newGroupName: string;
  newGroupParent: string;
  newJob: JobRequest;
  renameJobName: string;
  renameJobOpen: boolean;
  onConfirmDialogOpenChange: (open: boolean) => void;
  onConfirmDialogSubmit: () => Promise<void>;
  onCreateGroup: () => void;
  onCreateJob: () => void;
  onEditGroup: () => void;
  onEditGroupNameChange: (value: string) => void;
  onEditGroupOpenChange: (open: boolean) => void;
  onEditGroupParentChange: (value: string) => void;
  onNewGroupNameChange: (value: string) => void;
  onNewGroupOpenChange: (open: boolean) => void;
  onNewGroupParentChange: (value: string) => void;
  onNewJobChange: (value: JobRequest) => void;
  onNewJobOpenChange: (open: boolean) => void;
  onRenameJobNameChange: (value: string) => void;
  onRenameJobOpenChange: (open: boolean) => void;
  onRenameJobSubmit: () => void;
  onSavepointOpenChange: (open: boolean) => void;
  onSavepointSubmit: () => void;
  onSavepointTargetChange: (value: string) => void;
  onRunJobOpenChange: (open: boolean) => void;
  onRunJobSubmit: () => void;
  onRunPaimonTableStartupChange: (table: string, field: 'mode' | 'time' | 'snapshotId', value: string) => void;
  onRunPaimonStartupEnabledChange: (enabled: boolean) => void;
  onRunSavepointPathChange: (value: string) => void;
  onStopJobOpenChange: (open: boolean) => void;
  onStopJobSubmit: (reason: string) => void;
  onStopWithSavepointChange: (checked: boolean) => void;
  runJob: JobResponse | null;
  runPaimonSourceTables: string[];
  runPaimonStartupByTable: Record<string, { mode: string; time: string; snapshotId: string }>;
  runPaimonSourcesLoading: boolean;
  runPaimonStartupEnabled: boolean;
  runSavepointPath: string;
  runSavepoints: FlinkSavepointRecordResponse[];
  runSavepointsLoading: boolean;
  runSubmitting: boolean;
  savepointJob: JobResponse | null;
  savepointTarget: string;
  stopJobs: JobResponse[];
  stopWithSavepoint: boolean;
  submitPending: boolean;
  triggerSavepointPending: boolean;
  updatePending: boolean;
}) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [selectedTemplateCategory, setSelectedTemplateCategory] = useState('');
  const runPaimonBatch = runJob?.runtimeMode === 'BATCH';
  const channels = useDevelopmentNotificationChannels(hasToken);
  const templates = useDevelopmentJobTemplates(hasToken && createOpen, newJob.jobType ?? 'SQL');
  const serverConnections = useQuery({
    queryKey: getListServerConnectionsQueryKey(),
    queryFn: listServerConnections,
    enabled: hasToken && createOpen,
  });
  const starRocksConnections = useDevelopmentStarRocksConnections(hasToken && createOpen);
  const channelOptions = useMemo(
    () => [
      { label: '不启用告警渠道', value: '' },
      ...(channels.data ?? [])
        .filter((channel) => channel.enabled !== false && channel.id)
        .map((channel) => ({
          label: `${channel.name} (${channel.type})`,
          value: String(channel.id),
        })),
    ],
    [channels.data],
  );

  const alertRules = useMemo(
    () => new Set((newJob.alertRule ?? 'FAILED').split(',').map((s) => s.trim()).filter(Boolean)),
    [newJob.alertRule]
  );
  const availableClusterList = useMemo(
    () => clusterList.filter((cluster) => isRuntimeAvailableForExecutionMode(cluster, newJob.executionMode ?? 'standalone')),
    [clusterList, newJob.executionMode],
  );
  const submitTypeOptions = buildSubmitTypeOptions(newJob.jobType ?? 'SQL', newJob.executionMode ?? 'standalone');
  const templateRows = useMemo(() => (templates.data ?? []).filter((template) => templateMatchesJobType(template, newJob.jobType)), [templates.data, newJob.jobType]);
  const templatesByCategory = useMemo(() => {
    const grouped = new Map<string, JobTemplateResponse[]>();
    for (const template of templateRows) {
      const category = template.templateCategory || '未分类';
      grouped.set(category, [...(grouped.get(category) ?? []), template]);
    }
    return Array.from(grouped.entries());
  }, [templateRows]);
  const templateCategories = useMemo(() => templatesByCategory.map(([category]) => category), [templatesByCategory]);
  const filteredTemplates = useMemo(
    () => selectedTemplateCategory
      ? templateRows.filter((template) => (template.templateCategory || '未分类') === selectedTemplateCategory)
      : templateRows,
    [selectedTemplateCategory, templateRows],
  );
  const selectedTemplate = useMemo(
    () => templateRows.find((template) => getTemplateKey(template) === selectedTemplateId) ?? null,
    [selectedTemplateId, templateRows],
  );
  const previewContent = selectedTemplate?.content ?? newJob.content ?? '';
  const previewLines = useMemo(() => previewContent.split(/\r?\n/), [previewContent]);
  const previewLineCount = previewContent ? previewLines.length : 0;
  const newJobNameError = createOpen ? jobNameError(newJob.jobName) : undefined;
  const isFlinkJobType = newJob.jobType === 'SQL' || newJob.jobType === 'JAR';
  const isFlinkUdf = newJob.jobType === 'FLINK_UDF';
  const needsFlinkRuntime = isFlinkJobType || isFlinkUdf;
  const newJobClusterError = createOpen && needsFlinkRuntime && !newJob.clusterId ? '请选择 Flink 运行时' : undefined;
  const canCreateJob = Boolean(!jobNameError(newJob.jobName)
    && newJob.description?.trim()
    && newJob.jobTags?.split(/[,，]/).some((tag) => tag.trim())
    && (newJob.jobType === 'SHELL' ? newJob.serverConnectionId && newJob.content?.trim()
      : newJob.jobType === 'STARROCKS_SQL' ? newJob.starrocksConnectionId && newJob.content?.trim()
        : newJob.jobType === 'FLINK_UDF' ? newJob.clusterId && newJob.mainClass?.trim() && newJob.udfFunctionName?.trim() && newJob.content?.trim()
          : newJob.clusterId));
  const canEditGroup = Boolean(editGroupName.trim());
  const canCreateGroup = Boolean(newGroupName.trim());

  function toggleAlertRule(rule: string) {
    const nextRules = new Set(alertRules);
    if (nextRules.has(rule)) {
      nextRules.delete(rule);
    } else {
      nextRules.add(rule);
    }
    onNewJobChange({ ...newJob, alertRule: Array.from(nextRules).join(',') });
  }

  function applyJobTemplate(template: JobTemplateResponse) {
    setSelectedTemplateId(getTemplateKey(template));
    const templatedJob = applyTemplateContent(newJob, template);
    onNewJobChange({
      ...templatedJob,
      mainClass: template.mainClass ?? templatedJob.mainClass,
      udfFunctionName: template.udfFunctionName ?? templatedJob.udfFunctionName,
    });
  }

  function handleTemplateSelect(templateKey: string) {
    if (!templateKey) {
      setSelectedTemplateId(null);
      return;
    }
    const template = templateRows.find((item) => getTemplateKey(item) === templateKey);
    if (template) applyJobTemplate(template);
  }

  async function copyPreviewContent() {
    if (!previewContent.trim()) return;
    try {
      await navigator.clipboard.writeText(previewContent);
      toast.success('代码已复制');
    } catch {
      toast.error('复制失败，请手动复制');
    }
  }

  const stopSupportsSavepoint = stopJobs.length > 0
    && stopJobs.every((job) => job.jobType === 'SQL' || job.jobType === 'JAR');
  const [stopReason, setStopReason] = useState('');

  return (
    <>
      <Modal
        onOpenChange={(open) => {
          if (!open) {
            setSelectedTemplateId(null);
            setSelectedTemplateCategory('');
          }
          onNewJobOpenChange(open);
        }}
        open={createOpen}
        submitLabel="创建"
        title="新建作业"
        onSubmit={onCreateJob}
        disabled={submitPending}
        submitDisabled={submitPending || !canCreateJob}
        size="wide"
      >
        <div className="grid gap-4">
          <div className="grid gap-3 md:grid-cols-2">
          <Field
            label="作业名称"
            placeholder="flink-sql-demo"
            value={newJob.jobName ?? ''}
            onChange={(event) => onNewJobChange({ ...newJob, jobName: event.target.value })}
            required
            error={newJobNameError}
          />
          <SelectField
            label="所属目录"
            value={newJob.jobGroup || ''}
            onValueChange={(value) => onNewJobChange({ ...newJob, jobGroup: value })}
            options={[{ label: '未分组', value: '' }, ...groupOptions.map((group) => ({ label: group, value: group }))]}
          />
          <Field label="描述" required error={createOpen && !newJob.description?.trim() ? '请输入作业描述' : undefined} placeholder="说明这个作业的用途" value={newJob.description ?? ''} onChange={(event) => onNewJobChange({ ...newJob, description: event.target.value })} />
          <Field label="标签" required error={createOpen && !newJob.jobTags?.split(/[,，]/).some((tag) => tag.trim()) ? '请至少填写一个有效标签' : undefined} placeholder="例如：demo,batch,paimon" value={newJob.jobTags ?? ''} onChange={(event) => onNewJobChange({ ...newJob, jobTags: event.target.value })} />
          <div className="md:col-span-2">
            <Field label="文档链接" placeholder="例如：https://docs.example.com/job-doc" value={newJob.docUrl ?? ''} onChange={(event) => onNewJobChange({ ...newJob, docUrl: event.target.value })} />
          </div>
          </div>
          <div className={`grid gap-3 ${isFlinkUdf ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}>
          <SelectField
            label="作业类型"
            value={newJob.jobType}
            required
            onValueChange={(value) => {
              setSelectedTemplateId(null);
              setSelectedTemplateCategory('');
              onNewJobChange({
                ...newJob,
                content: value === 'SHELL' ? '#!/usr/bin/env bash\nset -euo pipefail\n\n' : value === 'STARROCKS_SQL' ? 'SELECT 1;' : value === 'FLINK_UDF' ? 'package com.example;\n\nimport org.apache.flink.table.functions.ScalarFunction;\n\npublic class MyFunction extends ScalarFunction {\n    public String eval(String value) {\n        return value == null ? null : value.trim();\n    }\n}\n' : (newJob.jobType === 'SHELL' || newJob.jobType === 'STARROCKS_SQL' ? '' : newJob.content),
                executionMode: value === 'SHELL' ? 'remote-shell' : (newJob.executionMode === 'remote-shell' ? 'standalone' : (newJob.executionMode ?? 'standalone')),
                jobType: value,
                mainClass: value === 'FLINK_UDF' ? (newJob.mainClass || 'com.example.MyFunction') : newJob.mainClass,
                udfFunctionName: value === 'FLINK_UDF' ? (newJob.udfFunctionName || 'my_text_transform') : undefined,
                runtimeMode: value === 'SQL' || value === 'JAR' ? (newJob.runtimeMode || 'STREAMING') : undefined,
                starrocksStatementType: value === 'STARROCKS_SQL' ? (newJob.starrocksStatementType ?? 'QUERY') : undefined,
                starrocksAssertionLogic: value === 'STARROCKS_SQL' ? (newJob.starrocksAssertionLogic ?? 'AND') : undefined,
                submitType: value === 'SHELL' ? 'SSH' : normalizeSubmitType(value, newJob.executionMode ?? 'standalone', newJob.submitType),
                clusterId: value === 'SQL' || value === 'JAR' || value === 'FLINK_UDF' ? newJob.clusterId : undefined,
              });
            }}
            options={[
              { label: 'Flink SQL', value: 'SQL' },
              { label: 'Flink JAR', value: 'JAR' },
              { label: 'StarRocks SQL', value: 'STARROCKS_SQL' },
              { label: 'Shell', value: 'SHELL' },
              { label: 'Flink UDF', value: 'FLINK_UDF' },
            ]}
          />
          {newJob.jobType === 'SQL' || newJob.jobType === 'JAR' ? (
            <SelectField
              label="运行模式"
              value={newJob.runtimeMode ?? 'STREAMING'}
              required
              onValueChange={(value) => onNewJobChange({ ...newJob, runtimeMode: value })}
              options={[
                { label: '流处理', value: 'STREAMING' },
                { label: '批处理', value: 'BATCH' },
              ]}
            />
          ) : null}
          {isFlinkUdf ? <SelectField
            label="Flink 运行时"
            value={String(newJob.clusterId ?? '')}
            onValueChange={(value) => onNewJobChange({ ...newJob, clusterId: Number(value) || undefined })}
            options={[{ label: '选择 Flink 运行时', value: '' }, ...clusterList.map((cluster) => ({ label: cluster.clusterName ?? '-', value: String(cluster.id ?? '') }))]}
            required
            error={newJobClusterError}
            hint="用于确定编译时依赖的 Flink Table API 和 Java 版本；UDF 本身不会部署到该运行时。"
          /> : null}
          {isFlinkJobType ? <SelectField
            label="部署模式"
            value={newJob.executionMode ?? 'standalone'}
            required
            onValueChange={(value) => {
              const selectedCluster = clusterList.find((cluster) => cluster.id === newJob.clusterId);
              const keepCluster = selectedCluster ? isRuntimeAvailableForExecutionMode(selectedCluster, value) : true;
              onNewJobChange({
                ...newJob,
                clusterId: keepCluster ? newJob.clusterId : undefined,
                executionMode: value,
                submitType: normalizeSubmitType(newJob.jobType ?? 'SQL', value, newJob.submitType),
              });
            }}
            options={[
              { label: 'Standalone Session', value: 'standalone' },
              { label: 'Kubernetes Session', value: 'k8s-session' },
              { label: 'Kubernetes Application', value: 'k8s-application' },
            ]}
          /> : null}
          </div>
          {newJob.jobType !== 'FLINK_UDF' ? <div className="grid gap-3 md:grid-cols-3">
          {isFlinkJobType ? <SelectField
            label="提交通道"
            value={normalizeSubmitType(newJob.jobType ?? 'SQL', newJob.executionMode ?? 'standalone', newJob.submitType)}
            disabled={submitTypeOptions.length === 1}
            required
            onValueChange={(value) => onNewJobChange({ ...newJob, submitType: value })}
            options={submitTypeOptions}
          /> : null}
          {isFlinkJobType ? <SelectField
            label="Flink 运行时"
            value={String(newJob.clusterId ?? '')}
            onValueChange={(value) => onNewJobChange({ ...newJob, clusterId: Number(value) || undefined })}
            options={[{ label: '选择 Flink 运行时', value: '' }, ...availableClusterList.map((cluster) => ({ label: cluster.clusterName ?? '-', value: String(cluster.id ?? '') }))]}
            required
            error={newJobClusterError}
          /> : newJob.jobType === 'STARROCKS_SQL' ? (
            <SelectField
              label="StarRocks 连接"
              value={String(newJob.starrocksConnectionId ?? '')}
              onValueChange={(value) => onNewJobChange({ ...newJob, starrocksConnectionId: Number(value) || undefined })}
              options={[{ label: '选择 StarRocks 连接', value: '' }, ...(starRocksConnections.data ?? []).map((connection) => ({ label: `${connection.connectionName} · ${connection.feAddress}:${connection.queryPort}`, value: String(connection.id) }))]}
              required
              error={createOpen && !newJob.starrocksConnectionId ? '请选择 StarRocks 连接' : undefined}
              hint="连接在资源中心 → StarRocks 中维护。"
            />
          ) : (
            <SelectField
              label="目标服务器"
              value={String(newJob.serverConnectionId ?? '')}
              onValueChange={(value) => onNewJobChange({ ...newJob, serverConnectionId: Number(value) || undefined })}
              options={[
                { label: '选择服务器连接', value: '' },
                ...(serverConnections.data?.list ?? []).map((server) => ({
                  label: `${server.connectionName} (${server.username}@${server.host}:${server.port})`,
                  value: String(server.id),
                })),
              ]}
              required
              error={createOpen && !newJob.serverConnectionId ? '请选择目标服务器' : undefined}
              hint="没有可选服务器？请先到资源中心 → 服务器完成连接配置与检测。"
            />
          )}
          {newJob.jobType !== 'FLINK_UDF' ? <SelectField
            label="告警通知渠道"
            value={String(newJob.alertChannelId ?? '')}
            onValueChange={(value) => {
              const channelId = Number(value) || undefined;
              onNewJobChange({
                ...newJob,
                alertChannelId: channelId,
                alertRecipients: '',
                alertRule: channelId ? (newJob.alertRule || 'FAILED') : '',
              });
            }}
            options={channelOptions}
          /> : null}
          </div> : null}
          {newJob.jobType === 'STARROCKS_SQL' ? (
            <p className="-mt-2 text-xs leading-relaxed text-muted-foreground">
              创建后会进入 SQL 编辑器。默认的 SELECT 1 可在编辑器中替换，保存后按正常流程发布作业版本。
            </p>
          ) : null}
          {newJob.jobType === 'FLINK_UDF' ? (
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="SQL 函数名" required placeholder="my_text_transform" value={newJob.udfFunctionName ?? ''} onChange={(event) => onNewJobChange({ ...newJob, udfFunctionName: event.target.value })} />
              <Field label="Java 类全名" required placeholder="com.example.MyFunction" value={newJob.mainClass ?? ''} onChange={(event) => onNewJobChange({ ...newJob, mainClass: event.target.value })} />
            </div>
          ) : null}
          {newJob.jobType !== 'FLINK_UDF' && newJob.alertChannelId ? (
            <div>
              <div className="mb-4"><JobAlertRecipientsField
                channelType={(channels.data ?? []).find((channel) => channel.id === newJob.alertChannelId)?.type}
                value={newJob.alertRecipients}
                onChange={(value) => onNewJobChange({ ...newJob, alertRecipients: value })}
              /></div>
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">告警策略</div>
              <div className="flex flex-wrap gap-4 rounded-lg border border-border bg-slate-50/50 p-2.5">
                {FLINK_JOB_ALERT_RULE_OPTIONS.map((item) => (
                  <label key={item.value} className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary/20"
                      checked={alertRules.has(item.value)}
                      onChange={() => toggleAlertRule(item.value)}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs font-medium leading-relaxed text-muted-foreground">
                告警配置会随作业发布版本固化；后续修改需重新发布版本后生效。
              </p>
            </div>
          ) : null}
          {newJob.jobType === 'SQL' || newJob.jobType === 'STARROCKS_SQL' || newJob.jobType === 'SHELL' || newJob.jobType === 'FLINK_UDF' ? <div className="border-t border-border-subtle pt-3">
            <div className="mb-2 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                  <span>作业模板</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-muted-foreground">可选</span>
                </div>
                <div className="mt-0.5 text-[11px] font-medium text-muted-foreground">当前类型：{newJob.jobType === 'SHELL' ? 'Shell' : newJob.jobType === 'STARROCKS_SQL' ? 'StarRocks SQL' : newJob.jobType === 'FLINK_UDF' ? 'Flink UDF' : 'Flink SQL'}。套用模板只填充代码，不改变作业名称、目录或连接配置。{newJob.jobType === 'STARROCKS_SQL' ? '查询成功即作业成功；如需按数据结果判定，请在作业设置中添加结果断言。' : ''}</div>
              </div>
            </div>
            {templatesByCategory.length ? (
              <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,0.85fr)]">
                <div className="min-w-0 rounded-lg border border-border-subtle bg-slate-50/70 p-3">
                  <div className="grid gap-3">
                    <SelectField
                      label="模板分类"
                      value={selectedTemplateCategory}
                      onValueChange={(value) => {
                        setSelectedTemplateCategory(value);
                        setSelectedTemplateId(null);
                      }}
                      options={[
                        { label: '全部分类', value: '' },
                        ...templateCategories.map((category) => ({ label: category, value: category })),
                      ]}
                    />
                  </div>
                  <div className="mt-3">
                    <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">模板列表</div>
                    <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 md:grid-cols-2">
                      <button
                        type="button"
                        aria-pressed={selectedTemplateId === null}
                        onClick={() => handleTemplateSelect('')}
                        className={cn(
                          'rounded-md border bg-white px-2.5 py-1.5 text-left transition hover:border-primary/30 hover:bg-primary/5',
                          selectedTemplateId === null ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-border',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 truncate text-xs font-bold text-slate-900">不使用模板</div>
                          {selectedTemplateId === null ? <span className="shrink-0 rounded bg-primary px-1 py-0.5 text-[10px] font-bold leading-none text-white">已选</span> : null}
                        </div>
                        <div className="mt-0.5 truncate text-[11px] leading-4 text-muted-foreground">保留当前 代码内容。</div>
                      </button>
                      {filteredTemplates.map((template) => {
                        const templateKey = getTemplateKey(template);
                        const selected = selectedTemplateId === templateKey;
                        return (
                          <button
                            key={templateKey}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => handleTemplateSelect(templateKey)}
                            className={cn(
                              'rounded-md border bg-white px-2.5 py-1.5 text-left transition hover:border-primary/30 hover:bg-primary/5',
                              selected ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-border',
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 truncate text-xs font-bold text-slate-900">{template.templateName ?? '未命名模板'}</div>
                              {selected ? <span className="shrink-0 rounded bg-primary px-1 py-0.5 text-[10px] font-bold leading-none text-white">已选</span> : null}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] leading-4 text-muted-foreground">{template.description || '点击后填充 代码内容'}</div>
                          </button>
                        );
                      })}
                      {filteredTemplates.length === 0 ? (
                        <div className="rounded-md border border-dashed border-border bg-white px-3 py-6 text-center text-xs font-medium text-muted-foreground md:col-span-2">
                          当前分类暂无模板。
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
                <div className="min-w-0 self-start rounded-lg border border-border-subtle bg-slate-950">
                  <div className="flex items-center justify-between gap-3 border-b border-white/10 px-3 py-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-slate-100">{selectedTemplate?.templateName ?? '当前 代码内容'}</div>
                      <div className="mt-0.5 text-[10px] font-semibold text-slate-400">{selectedTemplate ? '模板代码预览' : '默认代码预览'} · {previewLineCount} 行</div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void copyPreviewContent()}
                        disabled={!previewContent.trim()}
                        className="inline-flex h-6 items-center gap-1 rounded bg-white/10 px-1.5 text-[10px] font-bold text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Copy className="h-3 w-3" />
                        复制
                      </button>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-300">只读</span>
                    </div>
                  </div>
                  <div className="border-b border-white/10 px-3 py-2 text-[11px] font-medium leading-5 text-slate-300">
                    {selectedTemplate?.description || '使用默认 代码内容，创建后可在编辑器中继续调整。'}
                    {selectedTemplate?.jobTags ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {selectedTemplate.jobTags.split(',').map((tag) => tag.trim()).filter(Boolean).map((tag) => (
                          <span key={tag} className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold text-slate-200">{tag}</span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <pre className="h-64 overflow-auto p-3 font-mono text-[11px] leading-5 text-slate-100">
                    <code>{previewContent || '暂无代码内容'}</code>
                  </pre>
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border-subtle bg-slate-50/70 px-4 py-6 text-center text-xs font-medium text-muted-foreground">
                {templates.isLoading ? '正在加载模板…' : templates.isError ? '模板加载失败，请稍后重试。' : '当前类型暂无启用模板，可在平台管理的作业模板中维护。'}
              </div>
            )}
          </div> : null}
        </div>
      </Modal>

      <Modal onOpenChange={onEditGroupOpenChange} open={editGroupOpen} submitLabel="保存" title="编辑目录" onSubmit={onEditGroup} disabled={updatePending} submitDisabled={updatePending || !canEditGroup}>
        <div className="grid gap-3">
          <Field label="目录名称" placeholder="etl" value={editGroupName} onChange={(event) => onEditGroupNameChange(event.target.value)} required error={editGroupOpen && !editGroupName.trim() ? '请输入目录名称' : undefined} />
          <SelectField
            label="上级目录"
            value={editGroupParent}
            onValueChange={onEditGroupParentChange}
            options={[{ label: '根目录', value: '' }, ...groupOptions.filter((group) => group !== editingGroupPath && !group.startsWith(`${editingGroupPath}/`)).map((group) => ({ label: group, value: group }))]}
          />
        </div>
      </Modal>

      <Modal
        onOpenChange={onRenameJobOpenChange}
        open={renameJobOpen}
        submitLabel="保存"
        title="重命名作业"
        onSubmit={onRenameJobSubmit}
        disabled={updatePending}
        submitDisabled={updatePending || Boolean(jobNameError(renameJobName))}
        size="sm"
      >
        <Field
          label="作业名称"
          value={renameJobName}
          onChange={(event) => onRenameJobNameChange(event.target.value)}
          required
          error={renameJobOpen ? jobNameError(renameJobName) : undefined}
        />
      </Modal>

      <Modal onOpenChange={onNewGroupOpenChange} open={createGroupOpen} submitLabel="创建目录" title="新建作业目录" onSubmit={onCreateGroup} submitDisabled={!canCreateGroup}>
        <div className="grid gap-3">
          <SelectField label="父目录" value={newGroupParent} onValueChange={onNewGroupParentChange} options={[{ label: '根目录', value: '' }, ...groupOptions.map((group) => ({ label: group, value: group }))]} />
          <Field label="目录名称" placeholder="ods" value={newGroupName} onChange={(event) => onNewGroupNameChange(event.target.value)} required error={createGroupOpen && !newGroupName.trim() ? '请输入目录名称' : undefined} />
        </div>
      </Modal>

      <Modal
        open={stopJobs.length > 0}
        onOpenChange={(open) => {
          if (!open) setStopReason('');
          onStopJobOpenChange(open);
        }}
        submitLabel="停止作业"
        title={stopJobs.length > 1
          ? `批量停止作业 · ${stopJobs.length} 个`
          : `${stopJobs[0]?.jobType === 'STARROCKS_SQL' ? '停止 StarRocks SQL 作业' : stopJobs[0]?.jobType === 'SHELL' ? '停止 Shell 作业' : '停止 Flink 作业'} · ${stopJobs[0]?.jobName ?? ''}`}
        onSubmit={() => onStopJobSubmit(stopReason)}
        disabled={cancelDeletePending || triggerSavepointPending}
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm font-medium leading-6 text-muted-foreground">
            {stopJobs.length > 1 ? '确认停止所选运行实例？' : '确认停止当前运行实例？'}
          </p>
          {!stopWithSavepoint ? (
            <Textarea
              label="取消原因"
              placeholder="填写取消原因（选填）"
              value={stopReason}
              onChange={(event) => setStopReason(event.target.value)}
              maxLength={500}
              rows={3}
              hint="取消原因会记录在作业运行历史中。"
            />
          ) : null}
          {stopSupportsSavepoint ? (
            <label className="flex cursor-pointer select-none items-start gap-2 rounded-lg border border-border bg-slate-50 p-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-primary focus:ring-primary/20"
                checked={stopWithSavepoint}
                onChange={(event) => onStopWithSavepointChange(event.target.checked)}
              />
              <span>
                <span className="block text-xs font-bold text-slate-700">停止前触发 Savepoint</span>
                <span className="mt-1 block text-[11px] font-medium leading-5 text-muted-foreground">需要保留作业状态并在之后恢复时，请勾选此项。Savepoint 成功后作业将自动停止。</span>
              </span>
            </label>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={Boolean(runJob)}
        onOpenChange={onRunJobOpenChange}
        submitLabel={runSubmitting ? '正在启动…' : runJob?.jobType === 'STARROCKS_SQL' && runJob.starrocksStatementType === 'COMMAND' ? '确认执行变更' : '启动作业'}
        submitLoading={runSubmitting}
        title={`${runJob?.jobType === 'STARROCKS_SQL' ? '运行 StarRocks SQL 作业' : runJob?.jobType === 'SHELL' ? '运行 Shell 作业' : '启动 Flink 作业'} · ${runJob?.jobName ?? ''}`}
        onSubmit={onRunJobSubmit}
        disabled={runSavepointsLoading || (runPaimonStartupEnabled && runPaimonSourcesLoading) || runSubmitting}
        size="xl"
      >
        <div className="space-y-3">
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5">
            <div className="text-[11px] font-semibold text-blue-600">即将运行的版本</div>
            <div className="mt-0.5 text-sm font-bold text-blue-900">{runJob?.latestVersionName || '最新发布版本'}</div>
            <div className="mt-1 text-[11px] font-medium leading-5 text-blue-700">
              {runJob?.publishStatus === 'OUTDATED'
                ? '当前草稿还有未发布修改，本次仍运行上方已发布版本。'
                : '本次运行使用该发布版本的固定快照。'}
            </div>
          </div>
          {runJob?.jobType === 'SQL' || runJob?.jobType === 'JAR' ? (
            <>
              <SelectField
                label="从 Savepoint 恢复"
                value={runSavepointPath}
                onValueChange={onRunSavepointPathChange}
                options={[
                  {
                    label: Object.values(runPaimonStartupByTable).some((selection) => Boolean(selection.mode))
                      ? '不使用 Savepoint（使用 Paimon 表级启动设置）'
                      : '不使用 Savepoint（空状态启动）',
                    value: '',
                  },
                  ...runSavepoints.map((row) => ({
                    label: `${formatBackendUtcDateTime(row.createdAt)} · ${row.location}`,
                    value: row.location ?? '',
                  })),
                ]}
              />
              {runSavepointsLoading ? <p className="text-xs font-medium text-muted-foreground">正在加载 Savepoint……</p> : null}
              {!runSavepointPath && !runSavepointsLoading && !runSavepoints.length ? <p className="text-xs font-medium text-muted-foreground">当前没有可用的已完成 Savepoint，作业将从空状态启动。</p> : null}
              {runJob?.jobType === 'SQL' ? (
                <>
                  <div className="space-y-3">
                    <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border bg-slate-50 p-3">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-primary focus:ring-primary/20"
                        checked={runPaimonStartupEnabled}
                        onChange={(event) => onRunPaimonStartupEnabledChange(event.target.checked)}
                        disabled={Boolean(runSavepointPath)}
                      />
                      <span>
                        <span className="block text-xs font-bold text-slate-700">启用 Paimon 源表启动模式</span>
                        <span className="mt-1 block text-[11px] leading-5 text-muted-foreground">开启后可逐表设置 scan.mode；关闭时沿用 SQL 中各表原配置。</span>
                      </span>
                    </label>
                    {runPaimonStartupEnabled ? <>
                    <div>
                      <p className="text-xs font-bold text-slate-700">选择需要覆盖的 Paimon 源表</p>
                      <p className="mt-1 text-[11px] leading-5 text-muted-foreground">default 保留该表 SQL 原配置；未识别或未选择的表不追加参数。只作用于源表，不修改 Paimon sink。</p>
                    </div>
                    {runPaimonSourcesLoading ? (
                      <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">正在从本次实际运行的发布版本 SQL 识别 Paimon 源表……</p>
                    ) : runPaimonSourceTables.length ? runPaimonSourceTables.map((table) => {
                      const selection = runPaimonStartupByTable[table] ?? { mode: '', time: '', snapshotId: '' };
                      const timestampMillis = selection.time ? new Date(selection.time).getTime() : undefined;
                      const tablePath = table.split('.');
                      const tableNameSupported = tablePath.length === 3
                        && tablePath.every((part) => /^[\p{L}_][\p{L}\p{N}_$-]*$/u.test(part));
                      const optionPrefix = tableNameSupported ? `paimon.${tablePath.join('.')}` : null;
                      return (
                        <div key={table} className="space-y-2 rounded-lg border border-border bg-slate-50 p-3">
                          <p className="break-all font-mono text-xs font-semibold text-slate-800">{table}</p>
                          <SelectField
                            label="scan.mode"
                            value={selection.mode}
                            onValueChange={(value) => onRunPaimonTableStartupChange(table, 'mode', value)}
                            disabled={Boolean(runSavepointPath) || !tableNameSupported}
                            options={[
                              { label: 'default：沿用该表 SQL 配置，由 Paimon 自动判断', value: '' },
                              { label: runPaimonBatch ? 'latest-full：读取最新完整快照' : 'latest-full：先读最新完整快照，再读后续变更', value: 'latest-full' },
                              { label: runPaimonBatch ? 'latest：等同读取最新完整快照' : 'latest：只读启动后的新变更', value: 'latest' },
                              { label: runPaimonBatch ? 'from-timestamp：读取该时间对应的快照' : 'from-timestamp：从时间戳读变更', value: 'from-timestamp' },
                              { label: runPaimonBatch ? 'from-snapshot：读取指定 Snapshot' : 'from-snapshot：从 Snapshot 后读变更', value: 'from-snapshot' },
                              { label: runPaimonBatch ? 'from-snapshot-full：读取指定 Snapshot' : 'from-snapshot-full：先读指定 Snapshot，再读后续变更', value: 'from-snapshot-full' },
                            ]}
                          />
                          {!tableNameSupported ? <p className="text-[11px] leading-5 text-amber-800">该表名无法安全转换成 Paimon 表级动态配置键，请先调整为标准 catalog.database.table 名称。</p> : null}
                          {selection.mode === 'from-timestamp' ? <Field
                            label="起始时间"
                            type="datetime-local"
                            value={selection.time}
                            onChange={(event) => onRunPaimonTableStartupChange(table, 'time', event.target.value)}
                            disabled={Boolean(runSavepointPath)}
                            hint={`按浏览器本地时区填写。${runPaimonBatch ? '批处理读取该时间对应的快照。' : '流处理从该时间读后续变更，不先读完整快照。'}需确认该时间范围内的 Paimon 快照仍保留。`}
                          /> : null}
                          {['from-snapshot', 'from-snapshot-full'].includes(selection.mode) ? <Field
                            label="Snapshot ID"
                            type="number"
                            min="1"
                            value={selection.snapshotId}
                            onChange={(event) => onRunPaimonTableStartupChange(table, 'snapshotId', event.target.value)}
                            disabled={Boolean(runSavepointPath)}
                            hint={runPaimonBatch
                              ? '批处理读取指定 Snapshot，不持续读取后续变更。'
                              : selection.mode === 'from-snapshot'
                                ? '从该 Snapshot 之后读取变更，不先读取完整快照。'
                                : '先读取该 Snapshot 的完整状态，再继续读取后续变更。'}
                          /> : null}
                          {selection.mode && optionPrefix ? (
                            <div className="rounded-md border border-blue-200 bg-blue-50 p-2 text-[11px] leading-5 text-blue-900">
                              <p className="font-semibold">本次临时注入，不修改已发布 SQL</p>
                              <pre className="mt-1 overflow-x-auto rounded bg-white/80 p-2 font-mono">{[
                                `SET '${optionPrefix}.scan.mode' = '${selection.mode}';`,
                                selection.mode === 'from-timestamp' && Number.isFinite(timestampMillis)
                                  ? `SET '${optionPrefix}.scan.timestamp-millis' = '${timestampMillis}';`
                                  : null,
                                ['from-snapshot', 'from-snapshot-full'].includes(selection.mode) && selection.snapshotId
                                  ? `SET '${optionPrefix}.scan.snapshot-id' = '${selection.snapshotId}';`
                                  : null,
                              ].filter(Boolean).join('\n')}</pre>
                            </div>
                          ) : null}
                        </div>
                      );
                    }) : (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900">
                        未识别到 Paimon 源表，本次不注入表级启动配置；请确认 SQL 血缘已生成，或表使用了可识别的 Paimon catalog。
                      </div>
                    )}
                    {runSavepointPath ? <p className="text-xs font-medium text-muted-foreground">选择了 Savepoint 恢复，本次不应用表级 Paimon 启动设置。</p> : null}
                    </> : null}
                  </div>
                </>
              ) : !runSavepointPath && !runSavepointsLoading && runSavepoints.length > 0 ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium leading-5 text-amber-800">作业将从空状态启动，不恢复之前的计算状态。</p> : null}
            </>
          ) : runJob?.jobType === 'STARROCKS_SQL' ? (
            <div className={`rounded-lg px-3 py-2.5 text-xs leading-5 ${runJob.starrocksStatementType === 'COMMAND' ? 'border border-amber-200 bg-amber-50 text-amber-900' : 'border border-slate-200 bg-slate-50 text-slate-600'}`}>
              {runJob.starrocksStatementType === 'COMMAND'
                ? '此发布版本会直接执行 INSERT、UPDATE 或 DELETE，确认后将真实修改数据。'
                : 'StarRocks SQL 直接连接数据库运行；当前没有配置自动超时，运行中可使用停止操作取消。'}
            </div>
          ) : runJob?.jobType === 'SHELL' ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-5 text-slate-600">
              将在该发布版本指定的目标服务器上运行 Shell 脚本。
            </div>
          ) : null}
        </div>
      </Modal>

      <Modal
        onOpenChange={onSavepointOpenChange}
        open={Boolean(savepointJob) || batchSavepointJobs.length > 0}
        submitLabel="触发 Savepoint"
        title={batchSavepointJobs.length ? `批量触发 Savepoint · ${batchSavepointJobs.length} 个作业` : `触发 Savepoint · ${savepointJob?.jobName ?? ''}`}
        onSubmit={onSavepointSubmit}
        disabled={triggerSavepointPending}
      >
        <div className="space-y-4">
          {[...batchSavepointJobs, ...(savepointJob ? [savepointJob] : [])].every(isK8sApplicationJob) ? (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-medium leading-5 text-muted-foreground">K8s Application 使用运行时配置的 Savepoint 目录。</p>
          ) : (
            <div className="space-y-2">
              <Field label="Savepoint 保存路径 (目标目录)" placeholder="e.g. hdfs:///flink/savepoints/" value={savepointTarget} onChange={(event) => onSavepointTargetChange(event.target.value)} />
              {[...batchSavepointJobs, ...(savepointJob ? [savepointJob] : [])].some(isK8sApplicationJob) ? (
                <p className="text-[11px] font-medium text-muted-foreground">该目录仅用于 Standalone 作业；K8s Application 使用运行时配置目录。</p>
              ) : null}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmModal
        open={Boolean(confirmDialog)}
        title={confirmDialog?.title ?? '确认操作'}
        confirmLabel={confirmDialog?.submitLabel ?? '确认'}
        onClose={() => onConfirmDialogOpenChange(false)}
        onConfirm={() => {
          if (cancelDeletePending || deletePending) return;
          void onConfirmDialogSubmit();
        }}
        description={<p className="text-sm font-medium leading-6 text-muted-foreground">{confirmDialog?.description}</p>}
        tone={(confirmDialog?.submitLabel ?? '').includes('删除') ? 'danger' : 'default'}
      />
    </>
  );
}
