'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import {
  type JobRequest,
  type FlinkRuntimeResponse,
  useListFlinkJarResources,
  listStarRocksConnections,
  listServerConnections,
  getListServerConnectionsQueryKey,
} from '@/shared/api';
import { Button, Field, SelectField } from '@/components/ui';
import { getSqlRuntimeModeWarning, type FlinkConfigEntry, parseFlinkConfigEntries, stringifyFlinkConfigEntries } from '@/features/development/lib/job-command-preview';
import { buildSubmitTypeOptions, isRuntimeAvailableForExecutionMode, normalizeSubmitType } from '@/features/development/lib/execution-mode';
import {
  findK8sResourceFlinkConfig,
  findK8sRuntimeStorageConfig,
  findStandaloneControlledFlinkConfig,
  migrateK8sResourceFlinkConfig,
  migrateStandaloneControlledFlinkConfig,
  removeK8sRuntimeStorageConfig,
} from '@/features/development/lib/flink-resource-config';
import { flinkJarUsageLabel } from '@/shared/domain/flink-jar-usage';
import { isFlinkJarCompatible } from '@/shared/domain/flink-jar-compatibility';
import { jobNameError } from '@/features/development/lib/job-name';
import { useAuthStore } from '@/stores/auth-store';
import { FieldLabelWithHelp, standaloneDependencyModeMeta } from './shared';

function isDuplicatePublishedProfileCopy(
  resource: { resourceName?: string; resourceVersion?: string; checksum?: string; id?: number; compatibleFlinkVersion?: string },
  resources: Array<{ resourceName?: string; resourceVersion?: string; checksum?: string; id?: number; compatibleFlinkVersion?: string }>,
  flinkVersion?: string,
) {
  const suffix = `-flink-${flinkVersion}`;
  if (!flinkVersion || !resource.resourceName?.endsWith(suffix) || !resource.checksum) return false;
  const originalName = resource.resourceName.slice(0, -suffix.length);
  return resources.some((candidate) => candidate.id !== resource.id
    && candidate.resourceName === originalName
    && candidate.resourceVersion === resource.resourceVersion
    && candidate.checksum === resource.checksum
    && isFlinkJarCompatible(candidate.compatibleFlinkVersion, flinkVersion));
}

function OptionalPositiveNumberField({
  label,
  onChange,
  placeholder,
  resetKey,
  value,
}: {
  label: string;
  onChange: (value: number | undefined) => void;
  placeholder: string;
  resetKey: string;
  value?: number;
}) {
  return (
    <Field
      key={`${label}-${resetKey}`}
      label={label}
      type="number"
      step="0.1"
      min="0.1"
      defaultValue={value ?? ''}
      onChange={(event) => {
        if (event.target.value === '') {
          onChange(undefined);
          return;
        }
        const parsed = Number(event.target.value);
        if (Number.isFinite(parsed) && parsed > 0) onChange(parsed);
      }}
      onBlur={(event) => {
        const parsed = Number(event.currentTarget.value);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          event.currentTarget.value = value ? String(value) : '';
        }
      }}
      placeholder={placeholder}
    />
  );
}

type SettingsPanelProps = {
  clusterList: FlinkRuntimeResponse[];
  draft: JobRequest;
  groupOptions: string[];
  onChange: (value: JobRequest) => void;
};

function SettingsSectionTitle({ children }: { children: string }) {
  return <div className="border-b border-border-subtle pb-1 text-xs font-bold text-muted-foreground">{children}</div>;
}

export function SettingsPanel(props: SettingsPanelProps) {
  return props.draft.jobType === 'SHELL'
    ? <ShellSettingsPanel {...props} />
    : props.draft.jobType === 'STARROCKS_SQL'
      ? <StarRocksSqlSettingsPanel {...props} />
    : <FlinkSettingsPanel {...props} />;
}

function StarRocksSqlSettingsPanel({ draft, groupOptions, onChange }: SettingsPanelProps) {
  type Assertion = { target: 'ROW_COUNT' | 'COLUMN'; column?: string; operator: 'EQ' | 'NE' | 'GT' | 'GTE' | 'LT' | 'LTE' | 'IS_NULL' | 'IS_NOT_NULL'; expectedValue?: string };
  const fallbackAssertion: Assertion = { target: 'ROW_COUNT', operator: 'EQ', expectedValue: '0' };
  const parseAssertions = (): Assertion[] => {
    try {
      const value = JSON.parse(draft.starrocksResultAssertions ?? '[]');
      return Array.isArray(value) && value.length ? value as Assertion[] : [fallbackAssertion];
    } catch {
      return [fallbackAssertion];
    }
  };
  const assertions = parseAssertions();
  const updateAssertions = (next: Assertion[]) => onChange({ ...draft, starrocksResultAssertions: JSON.stringify(next) });
  const connections = useQuery({
    queryKey: ['starrocks-connections-for-job'],
    queryFn: () => listStarRocksConnections({ page: 1, size: 500 }),
  });
  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="mb-3 border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">StarRocks SQL 作业配置</div>
      <div className="space-y-4">
        <section className="space-y-3">
          <SettingsSectionTitle>基本信息</SettingsSectionTitle>
        <Field label="作业名称" value={draft.jobName ?? ''} onChange={(event) => onChange({ ...draft, jobName: event.target.value })} required error={jobNameError(draft.jobName)} />
        <SelectField label="所属目录" value={draft.jobGroup ?? ''} onValueChange={(value) => onChange({ ...draft, jobGroup: value })} options={[{ label: '未分组', value: '' }, ...groupOptions.map((group) => ({ label: group, value: group }))]} />
        <Field label="标签" placeholder="例如：dim,inspection" value={draft.jobTags ?? ''} onChange={(event) => onChange({ ...draft, jobTags: event.target.value })} />
        <Field label="描述" value={draft.description ?? ''} onChange={(event) => onChange({ ...draft, description: event.target.value })} />
        <Field label="文档链接" placeholder="例如：https://docs.example.com/job-doc" value={draft.docUrl ?? ''} onChange={(event) => onChange({ ...draft, docUrl: event.target.value })} />
        </section>
        <section className="space-y-3 border-t border-border-subtle pt-4">
          <SettingsSectionTitle>运行配置</SettingsSectionTitle>
        <SelectField
          label="StarRocks 连接"
          value={String(draft.starrocksConnectionId ?? '')}
          onValueChange={(value) => onChange({ ...draft, starrocksConnectionId: Number(value) || undefined })}
          options={[{ label: '选择 StarRocks 连接', value: '' }, ...(connections.data?.list ?? []).map((connection) => ({ label: `${connection.connectionName} · ${connection.feAddress}:${connection.queryPort}`, value: String(connection.id) }))]}
          required
          error={!draft.starrocksConnectionId ? '请选择 StarRocks 连接' : undefined}
          hint="连接在资源中心 → StarRocks 中维护。"
        />
        <SelectField
          label="执行方式"
          value={draft.starrocksExecutionMode ?? 'QUERY'}
          onValueChange={(value) => onChange({ ...draft, starrocksExecutionMode: value })}
          options={[
            { label: '查询 · SELECT', value: 'QUERY' },
            { label: '结果校验 · 按条件判定', value: 'CHECK' },
            { label: '数据变更 · INSERT / UPDATE / DELETE', value: 'COMMAND' },
          ]}
        />
        {draft.starrocksExecutionMode === 'CHECK' ? (
          <div className="space-y-2 rounded-lg border border-border-subtle bg-slate-50/60 p-3">
            <div className="flex items-center justify-between gap-3">
              <div><div className="text-xs font-bold text-foreground">结果断言</div><div className="mt-0.5 text-[11px] text-muted-foreground">条件满足时作业成功；异常明细通常设为“返回行数 = 0”。</div></div>
              <SelectField label="组合" value={draft.starrocksAssertionLogic ?? 'AND'} onValueChange={(value) => onChange({ ...draft, starrocksAssertionLogic: value })} options={[{ label: '全部满足', value: 'AND' }, { label: '任一满足', value: 'OR' }]} />
            </div>
            {assertions.map((assertion, index) => {
              const patchAssertion = (patch: Partial<Assertion>) => updateAssertions(assertions.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
              return <div key={index} className="grid gap-2 rounded-md border border-border-subtle bg-white p-2 md:grid-cols-2">
                <SelectField label="检查对象" value={assertion.target} onValueChange={(value) => patchAssertion({ target: value as Assertion['target'] })} options={[{ label: '返回行数', value: 'ROW_COUNT' }, { label: '结果列', value: 'COLUMN' }]} />
                {assertion.target === 'COLUMN' ? <Field label="结果列名" value={assertion.column ?? ''} onChange={(event) => patchAssertion({ column: event.target.value })} placeholder="例如 abnormal_count" /> : null}
                <SelectField label="比较方式" value={assertion.operator} onValueChange={(value) => patchAssertion({ operator: value as Assertion['operator'] })} options={[{ label: '等于', value: 'EQ' }, { label: '不等于', value: 'NE' }, { label: '大于', value: 'GT' }, { label: '大于等于', value: 'GTE' }, { label: '小于', value: 'LT' }, { label: '小于等于', value: 'LTE' }, { label: '为空', value: 'IS_NULL' }, { label: '非空', value: 'IS_NOT_NULL' }]} />
                {!['IS_NULL', 'IS_NOT_NULL'].includes(assertion.operator) ? <Field label="期望值" value={assertion.expectedValue ?? ''} onChange={(event) => patchAssertion({ expectedValue: event.target.value })} placeholder="输入比较值" /> : null}
                <div className="flex items-end justify-end md:col-span-2"><Button type="button" size="sm" variant="ghost" disabled={assertions.length === 1} onClick={() => updateAssertions(assertions.filter((_, itemIndex) => itemIndex !== index))}>删除条件</Button></div>
              </div>;
            })}
            <Button type="button" size="sm" variant="secondary" onClick={() => updateAssertions([...assertions, fallbackAssertion])}>添加断言</Button>
          </div>
        ) : null}
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium leading-5 text-emerald-800">保存并发布后，任务调度节点通过作业 ID 引用该版本。修改连接、SQL 或断言后需重新发布，再在工作流中保存以切换版本。</div>
        </section>
      </div>
    </div>
  );
}

function ShellSettingsPanel({ draft, groupOptions, onChange }: SettingsPanelProps) {
  const connections = useQuery({ queryKey: getListServerConnectionsQueryKey(), queryFn: listServerConnections });
  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="mb-3 border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">Shell 作业配置</div>
      <div className="space-y-4">
        <section className="space-y-3">
          <SettingsSectionTitle>基本信息</SettingsSectionTitle>
        <Field label="作业名称" value={draft.jobName ?? ''} onChange={(event) => onChange({ ...draft, jobName: event.target.value })} required error={jobNameError(draft.jobName)} />
        <SelectField label="所属目录" value={draft.jobGroup ?? ''} onValueChange={(value) => onChange({ ...draft, jobGroup: value })} options={[{ label: '未分组', value: '' }, ...groupOptions.map((group) => ({ label: group, value: group }))]} />
        <Field label="标签" placeholder="例如：shell,maintenance" value={draft.jobTags ?? ''} onChange={(event) => onChange({ ...draft, jobTags: event.target.value })} />
        <Field label="描述" value={draft.description ?? ''} onChange={(event) => onChange({ ...draft, description: event.target.value })} />
        <Field label="文档链接" placeholder="例如：https://docs.example.com/job-doc" value={draft.docUrl ?? ''} onChange={(event) => onChange({ ...draft, docUrl: event.target.value })} />
        </section>
        <section className="space-y-3 border-t border-border-subtle pt-4">
          <SettingsSectionTitle>运行配置</SettingsSectionTitle>
        <SelectField
          label="目标服务器"
          value={String(draft.serverConnectionId ?? '')}
          onValueChange={(value) => onChange({ ...draft, serverConnectionId: Number(value) || undefined })}
          options={[
            { label: '选择服务器连接', value: '' },
            ...(connections.data?.list ?? []).map((server) => ({ label: `${server.connectionName} (${server.username}@${server.host}:${server.port})`, value: String(server.id) })),
          ]}
          required
          error={!draft.serverConnectionId ? '请选择目标服务器' : undefined}
          hint="没有可选服务器？请先到资源中心 → 服务器完成连接配置与检测。"
        />
        <Field label="远端工作目录（可选）" placeholder="例如 /opt/rayflow/scripts" value={draft.shellWorkingDirectory ?? ''} onChange={(event) => onChange({ ...draft, shellWorkingDirectory: event.target.value })} />
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium leading-5 text-emerald-800">服务器、工作目录和脚本会随发布版本固化；任务调度只引用该发布版本。</div>
        </section>
      </div>
    </div>
  );
}

function FlinkSettingsPanel({
  clusterList,
  draft,
  groupOptions,
  onChange,
}: SettingsPanelProps) {
  const hasToken = useAuthStore((state) => state.authenticated);
  const [flinkConfigMode, setFlinkConfigMode] = useState<'visual' | 'json'>('visual');
  const [visualFlinkConfigEntries, setVisualFlinkConfigEntries] = useState<FlinkConfigEntry[]>([]);
  const lastSyncedFlinkConfigRef = useRef<string | undefined>(undefined);
  const jarResources = useListFlinkJarResources(undefined, { query: { enabled: hasToken, refetchOnMount: 'always' } });
  const activeJarResources = useMemo(
    () => (jarResources.data?.list ?? []).filter((resource) => resource.status === 'ACTIVE' && resource.id),
    [jarResources.data?.list],
  );
  const selectedDependencyIds = useMemo(
    () => new Set((draft.dependencyRefs ?? '').split(',').map((value) => value.trim()).filter(Boolean)),
    [draft.dependencyRefs],
  );
  const selectedCluster = useMemo(
    () => clusterList.find((cluster) => cluster.id === draft.clusterId),
    [clusterList, draft.clusterId],
  );
  const dependencyJarResources = useMemo(
    () => activeJarResources.filter((resource) =>
      (!draft.jarUri || resource.storageUri !== draft.jarUri)
      && (!isDuplicatePublishedProfileCopy(resource, activeJarResources, selectedCluster?.flinkVersion)
        || selectedDependencyIds.has(String(resource.id)))
      && (isFlinkJarCompatible(resource.compatibleFlinkVersion, selectedCluster?.flinkVersion)
        || selectedDependencyIds.has(String(resource.id)))),
    [activeJarResources, draft.jarUri, selectedCluster?.flinkVersion, selectedDependencyIds],
  );
  const runtimeModeWarning = useMemo(
    () => draft.jobType === 'SQL' ? getSqlRuntimeModeWarning(draft.content, draft.runtimeMode) : undefined,
    [draft.content, draft.jobType, draft.runtimeMode],
  );
  const isSelectedK8sApplicationRuntime = selectedCluster?.clusterType === 'kubernetes'
    && selectedCluster?.deploymentMode === 'application';
  const isSelectedStandaloneRuntime = Boolean(selectedCluster)
    && !isSelectedK8sApplicationRuntime;
  const standaloneDependencyMode = standaloneDependencyModeMeta(selectedCluster?.jarBaseline);
  const runtimeDisplayName = selectedCluster?.clusterName || '当前运行时';
  const isRuntimeManagedStandaloneRuntime = isSelectedStandaloneRuntime
    && selectedCluster?.jarBaseline === 'RUNTIME_MANAGED';
  const selectableDependencyJarResources = (isRuntimeManagedStandaloneRuntime
    ? []
    : [...dependencyJarResources])
    .sort((left, right) =>
      Number(selectedDependencyIds.has(String(right.id)))
      - Number(selectedDependencyIds.has(String(left.id))));
  const dependencyUsageHint = !selectedCluster
      ? '请先选择 Flink 运行时；RayFlow 会按该运行时的依赖处理方式决定附加 JAR 是随作业提交、打入镜像，还是完全由运行时自行提供。'
      : isSelectedK8sApplicationRuntime
      ? `K8s Application：运行时「${runtimeDisplayName}」会按资源中心的“部署类型”写入当前作业镜像。S3 Plugin 由 Flink 基础镜像提供并在构建时启用，不属于附加 JAR。`
      : isRuntimeManagedStandaloneRuntime
      ? `运行时级：Session 运行时「${runtimeDisplayName}」自行处理作业依赖，RayFlow 不会随作业提交附加 JAR。`
      : `作业级：Session 运行时「${runtimeDisplayName}」未声明全局依赖处理，所选依赖会随作业提交。S3 Plugin 不能作为附加 JAR，使用 S3 时请让管理员按运行时说明从 Flink 的 opt 目录启用。`;

  function toggleDependency(resourceId: number) {
    const nextIds = new Set(selectedDependencyIds);
    const idValue = String(resourceId);
    if (nextIds.has(idValue)) {
      nextIds.delete(idValue);
    } else {
      nextIds.add(idValue);
    }
    onChange({ ...draft, dependencyRefs: Array.from(nextIds).join(',') });
  }

  const paimonCdcPreset = useMemo(() => {
    if (draft.jobType !== 'JAR'
      || draft.mainClass?.trim() !== 'org.apache.paimon.flink.action.FlinkActions') return null;
    const args = draft.args?.trim() ?? '';
    const presets = [
      { action: 'mysql_sync_database', label: 'MySQL CDC', resources: [['flink-sql-connector-mysql-cdc', '3.6.0-2.2'], ['mysql-connector-java', '8.0.27']] },
      { action: 'mysql_sync_table', label: 'MySQL CDC', resources: [['flink-sql-connector-mysql-cdc', '3.6.0-2.2'], ['mysql-connector-java', '8.0.27']] },
      { action: 'mongodb_sync_database', label: 'MongoDB CDC', resources: [['flink-sql-connector-mongodb-cdc', '3.6.0-2.2']] },
      { action: 'mongodb_sync_table', label: 'MongoDB CDC', resources: [['flink-sql-connector-mongodb-cdc', '3.6.0-2.2']] },
      { action: 'postgres_sync_table', label: 'PostgreSQL CDC', resources: [['flink-sql-connector-postgres-cdc', '3.6.0-2.2']] },
      { action: 'kafka_sync_database', label: 'Kafka CDC', resources: [['flink-sql-connector-kafka', '5.0.0-2.2']] },
      { action: 'kafka_sync_table', label: 'Kafka CDC', resources: [['flink-sql-connector-kafka', '5.0.0-2.2']] },
    ];
    const action = args.split(/\s+/, 1)[0];
    const preset = presets.find((candidate) => action === candidate.action);
    if (!preset) return null;
    const resources = [
      ['paimon-flink', '1.4.2'],
      ['paimon-flink-cdc', '1.4.2'],
      ...preset.resources,
    ];
    return {
      label: preset.label,
      resourceNames: new Set(resources.map(([name]) => name)),
      resourceKeys: new Set(resources.map(([name, version]) => `${name}:${version}`)),
    };
  }, [draft.args, draft.jobType, draft.mainClass]);

  function applyPaimonCdcDependencies() {
    if (!paimonCdcPreset) return;
    const nextIds = new Set(selectedDependencyIds);
    selectableDependencyJarResources.forEach((resource) => {
      if (resource.id && paimonCdcPreset.resourceNames.has(resource.resourceName ?? '')) {
        nextIds.delete(String(resource.id));
      }
      const resourceKey = `${resource.resourceName ?? ''}:${resource.resourceVersion ?? ''}`;
      if (resource.id && paimonCdcPreset.resourceKeys.has(resourceKey)) {
        nextIds.add(String(resource.id));
      }
    });
    onChange({ ...draft, dependencyRefs: Array.from(nextIds).join(',') });
  }

  const availableClusterList = useMemo(
    () => clusterList.filter((cluster) => isRuntimeAvailableForExecutionMode(cluster, draft.executionMode ?? 'standalone')),
    [clusterList, draft.executionMode],
  );
  const submitTypeOptions = buildSubmitTypeOptions(draft.jobType ?? 'SQL', draft.executionMode ?? 'standalone');
  const flinkConfigState = useMemo(() => parseFlinkConfigEntries(draft.flinkConfig), [draft.flinkConfig]);
  const reservedK8sResourceEntries = useMemo(
    () => ['k8s-application', 'k8s-session'].includes(draft.executionMode ?? '') ? findK8sResourceFlinkConfig(draft.flinkConfig) : [],
    [draft.executionMode, draft.flinkConfig],
  );
  const reservedK8sStorageEntries = useMemo(
    () => draft.executionMode === 'k8s-application' ? findK8sRuntimeStorageConfig(draft.flinkConfig) : [],
    [draft.executionMode, draft.flinkConfig],
  );
  const reservedStandaloneEntries = useMemo(
    () => draft.executionMode === 'standalone' ? findStandaloneControlledFlinkConfig(draft.flinkConfig) : [],
    [draft.executionMode, draft.flinkConfig],
  );
  const effectiveK8sResources = useMemo(() => ({
    jobManagerMemory: draft.jobManagerMemory?.trim() || selectedCluster?.defaultJobManagerMemory || '1024Mi',
    jobManagerCpu: draft.jobManagerCpu || selectedCluster?.defaultJobManagerCpu || 1,
    taskManagerMemory: draft.taskManagerMemory?.trim() || selectedCluster?.defaultTaskManagerMemory || '1024Mi',
    taskManagerCpu: draft.taskManagerCpu || selectedCluster?.defaultTaskManagerCpu || 1,
    taskSlots: draft.taskSlots || selectedCluster?.defaultTaskSlots || 1,
  }), [draft.jobManagerCpu, draft.jobManagerMemory, draft.taskManagerCpu, draft.taskManagerMemory, draft.taskSlots, selectedCluster]);

  useEffect(() => {
    if (draft.flinkConfig === lastSyncedFlinkConfigRef.current) return;
    lastSyncedFlinkConfigRef.current = draft.flinkConfig;
    setVisualFlinkConfigEntries(flinkConfigState.invalid ? [] : flinkConfigState.entries);
  }, [draft.flinkConfig, flinkConfigState.entries, flinkConfigState.invalid]);

  function updateFlinkConfigEntries(entries: FlinkConfigEntry[]) {
    const nextConfig = stringifyFlinkConfigEntries(entries);
    lastSyncedFlinkConfigRef.current = nextConfig;
    setVisualFlinkConfigEntries(entries);
    onChange({ ...draft, flinkConfig: nextConfig });
  }

  function updateFlinkConfigEntry(index: number, patch: Partial<FlinkConfigEntry>) {
    updateFlinkConfigEntries(visualFlinkConfigEntries.map((entry, currentIndex) => (
      currentIndex === index ? { ...entry, ...patch } : entry
    )));
  }

  function addFlinkConfigEntry() {
    updateFlinkConfigEntries([...visualFlinkConfigEntries, { key: '', value: '' }]);
  }

  function migrateReservedK8sResources() {
    const result = migrateK8sResourceFlinkConfig(draft);
    onChange(result.draft);
    if (result.invalidKeys.length) {
      toast.error('部分运行资源值格式不正确，请修正后重新迁移');
      return;
    }
    toast.success(`已迁移并清理 ${result.migratedKeys.length} 项受控配置`);
  }

  function migrateReservedStandaloneConfig() {
    const result = migrateStandaloneControlledFlinkConfig(draft);
    onChange(result.draft);
    if (result.invalidKeys.length) {
      toast.error('parallelism.default 必须是大于等于 1 的整数，请修正后重新迁移');
      return;
    }
    toast.success(`已迁移并清理 ${result.migratedKeys.length} 项 Standalone 资源配置`);
  }

  function useK8sRuntimeStorage() {
    onChange(removeK8sRuntimeStorageConfig(draft));
    toast.success('已改为使用 K8s 运行时的作业独立存储目录');
  }

  return (
    <div className="rounded-xl border border-border-subtle bg-white p-5 shadow-card">
      <div className="mb-3 border-b border-border-subtle pb-2 text-xs font-bold text-muted-foreground">作业参数配置</div>
      <div className="space-y-4">
        <section className="space-y-3">
          <SettingsSectionTitle>基本信息</SettingsSectionTitle>
        <Field label="作业名称" value={draft.jobName ?? ''} onChange={(event) => onChange({ ...draft, jobName: event.target.value })} required error={jobNameError(draft.jobName)} />
        <SelectField
          label="所属目录"
          value={draft.jobGroup ?? ''}
          onValueChange={(value) => onChange({ ...draft, jobGroup: value })}
          options={[{ label: '未分组', value: '' }, ...groupOptions.map((group) => ({ label: group, value: group }))]}
        />
        <Field label="标签" placeholder="例如：demo,batch,paimon" value={draft.jobTags ?? ''} onChange={(event) => onChange({ ...draft, jobTags: event.target.value })} />
        <Field label="描述" value={draft.description ?? ''} onChange={(event) => onChange({ ...draft, description: event.target.value })} />
        <Field label="文档链接" placeholder="例如：https://docs.example.com/job-doc" value={draft.docUrl ?? ''} onChange={(event) => onChange({ ...draft, docUrl: event.target.value })} />
        </section>
        <section className="space-y-3 border-t border-border-subtle pt-4">
          <SettingsSectionTitle>运行配置</SettingsSectionTitle>
        <SelectField
          label="作业类型"
          value={draft.jobType ?? 'SQL'}
          required
          onValueChange={(value) => {
            onChange({
              ...draft,
              args: value === 'SQL' ? '' : draft.args,
              content: value === 'SHELL' ? '#!/usr/bin/env bash\nset -euo pipefail\n\n' : value === 'JAR' ? '' : value === 'STARROCKS_SQL' ? 'SELECT 1;' : draft.content,
              executionMode: value === 'SHELL' ? 'remote-shell' : (draft.executionMode ?? 'standalone'),
              jobType: value,
              runtimeMode: value === 'SQL' || value === 'JAR' ? (draft.runtimeMode || 'STREAMING') : undefined,
              submitType: value === 'SHELL' ? 'SSH' : normalizeSubmitType(value, draft.executionMode ?? 'standalone', draft.submitType),
              clusterId: value === 'SQL' || value === 'JAR' ? draft.clusterId : undefined,
            });
          }}
          options={[
            { label: 'Flink SQL', value: 'SQL' },
            { label: 'Flink JAR', value: 'JAR' },
            { label: 'StarRocks SQL', value: 'STARROCKS_SQL' },
            { label: 'Shell', value: 'SHELL' },
          ]}
        />
        {draft.jobType === 'SQL' || draft.jobType === 'JAR' ? (
          <div>
            <FieldLabelWithHelp
              label="运行模式"
              content={draft.jobType === 'JAR'
                ? '标识 JAR 作业按有限数据批处理执行，还是作为无界流任务持续运行；用于运维筛选、目录标记和调度认知。'
                : 'SQL 未设置 execution.runtime-mode 时使用此选项；SQL SET 的优先级更高。'}
            />
            <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-slate-50 p-1">
              {[
                { label: '流处理', value: 'STREAMING' },
                { label: '批处理', value: 'BATCH' },
              ].map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => onChange({ ...draft, runtimeMode: item.value })}
                  className={`h-8 rounded-md text-xs font-bold transition ${
                    (draft.runtimeMode || 'STREAMING') === item.value
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-muted-foreground hover:text-slate-700'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {runtimeModeWarning ? (
              <div className="mt-1.5 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs font-semibold text-amber-900">
                {runtimeModeWarning}
              </div>
            ) : null}
          </div>
        ) : null}
        <SelectField
          label="部署模式"
          value={draft.executionMode ?? 'standalone'}
          required
          onValueChange={(value) => {
            const selectedCluster = clusterList.find((cluster) => cluster.id === draft.clusterId);
            const keepCluster = selectedCluster ? isRuntimeAvailableForExecutionMode(selectedCluster, value) : true;
            onChange({
              ...draft,
              clusterId: keepCluster ? draft.clusterId : undefined,
              executionMode: value,
              submitType: normalizeSubmitType(draft.jobType ?? 'SQL', value, draft.submitType),
            });
          }}
          options={[
            { label: 'Standalone Session', value: 'standalone' },
            { label: 'Kubernetes Session', value: 'k8s-session' },
            { label: 'Kubernetes Application', value: 'k8s-application' },
          ]}
        />
        <SelectField
          label="提交通道"
          value={normalizeSubmitType(draft.jobType ?? 'SQL', draft.executionMode ?? 'standalone', draft.submitType)}
          disabled={submitTypeOptions.length === 1}
          required
          onValueChange={(value) => onChange({ ...draft, submitType: value })}
          options={submitTypeOptions}
        />
        <SelectField
          label="Flink 运行时"
          value={String(draft.clusterId ?? '')}
          onValueChange={(value) => onChange({ ...draft, clusterId: Number(value) || undefined })}
          options={[
            { label: '选择 Flink 运行时', value: '' },
            ...availableClusterList.map((cluster) => ({ label: cluster.clusterName ?? '-', value: String(cluster.id ?? '') })),
          ]}
          required
          error={!draft.clusterId ? '请选择 Flink 运行时' : undefined}
        />
        {draft.executionMode === 'k8s-session' ? (
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] leading-5 text-sky-900">
            Kubernetes Session 的 SQL 作业支持 REST / SQL Gateway，JAR 使用 REST。SQL Gateway 随运行时自动部署，使用前请确认其状态正常。JM/TM 资源和 Slots 由共享运行时管理；停止本作业不会停止共享集群或 Gateway。
          </div>
        ) : null}
        {draft.executionMode === 'standalone' ? (
          <div className={`rounded-lg border px-3 py-2 text-[11px] font-medium leading-5 ${selectedCluster ? standaloneDependencyMode.toneClassName : 'border-slate-200 bg-slate-50 text-slate-600'}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold">Standalone 依赖处理方式</span>
              <span className="shrink-0 rounded bg-white/80 px-2 py-0.5 text-[10px] font-bold">
                {selectedCluster ? standaloneDependencyMode.shortLabel : '未选择'}
              </span>
            </div>
            <div className="mt-1">
              {selectedCluster
                ? `${runtimeDisplayName}：${standaloneDependencyMode.label}`
                : '选择 Standalone 运行时后，这里会显示该运行时的依赖处理方式。'}
            </div>
            {selectedCluster ? (
              <div className="mt-1 opacity-90">{standaloneDependencyMode.description}</div>
            ) : null}
          </div>
        ) : null}
        <Field
          key={`parallelism-${draft.jobName ?? 'new'}-${reservedStandaloneEntries.length}-${reservedK8sResourceEntries.length}`}
          label="并行度"
          type="number"
          defaultValue={draft.parallelism ?? 1}
          onChange={(event) => {
            const value = event.target.value;
            const parsed = Number(value);
            if (value !== '' && Number.isInteger(parsed) && parsed >= 1) {
              onChange({ ...draft, parallelism: parsed });
            }
          }}
          onBlur={(event) => {
            const parsed = Number(event.currentTarget.value);
            if (!Number.isInteger(parsed) || parsed < 1) {
              event.currentTarget.value = String(draft.parallelism ?? 1);
            }
          }}
          min={1}
          step={1}
          required
        />
        {draft.executionMode === 'k8s-application' ? (
          <div className="space-y-3 rounded-xl border border-border-subtle bg-slate-50/70 p-3">
            <div>
              <FieldLabelWithHelp
                label="作业镜像"
                content="作业镜像由发布版本时的镜像构建流程生成并回写，不支持在作业配置中手动填写。"
              />
              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                <div className="break-all font-mono text-xs leading-5 text-slate-700">
                  {draft.applicationImage?.trim() || '发布版本并完成镜像构建后自动生成'}
                </div>
                <div className="mt-1 text-[11px] font-medium text-slate-400">
                  由镜像仓库配置、发布版本和 Worker 构建任务共同生成。
                </div>
              </div>
            </div>
            <div>
              <FieldLabelWithHelp
                label="运行资源"
                content="这里填写 Flink Operator 组件 resource；留空则继承运行时默认值。"
              />
              <div className="mb-2 space-y-2 rounded-lg border border-sky-200 bg-sky-50/70 p-2 text-[11px] font-medium leading-5 text-sky-900">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-md border border-sky-100 bg-white/70 px-2.5 py-2">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="font-bold">运行时默认</span>
                      <span className="truncate text-sky-600">{selectedCluster?.clusterName || '未选择'}</span>
                    </div>
                    <div className="text-sky-800">
                      JM {selectedCluster?.defaultJobManagerMemory || '1024Mi'} / {selectedCluster?.defaultJobManagerCpu || 1} CPU
                    </div>
                    <div className="text-sky-800">
                      TM {selectedCluster?.defaultTaskManagerMemory || '1024Mi'} / {selectedCluster?.defaultTaskManagerCpu || 1} CPU / Slots {selectedCluster?.defaultTaskSlots || 1}
                    </div>
                  </div>
                  <div className="rounded-md border border-sky-100 bg-white px-2.5 py-2">
                    <div className="mb-1 font-bold">当前作业生效</div>
                    <div className="text-sky-800">
                      JM {effectiveK8sResources.jobManagerMemory} / {effectiveK8sResources.jobManagerCpu} CPU
                    </div>
                    <div className="text-sky-800">
                      TM {effectiveK8sResources.taskManagerMemory} / {effectiveK8sResources.taskManagerCpu} CPU / Slots {effectiveK8sResources.taskSlots}
                    </div>
                  </div>
                </div>
                <div className="space-y-1 rounded-md bg-sky-100/60 px-2.5 py-2 text-sky-800">
                  <div>* 留空继承运行时默认值，填写后仅覆盖当前作业。</div>
                  <div>* 需要放大 CPU limit 时，在高级 Flink 配置中添加 limit-factor。</div>
                  <div>* 不要在 Pod Template 中覆盖主容器 resources。</div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="JM 内存" value={draft.jobManagerMemory ?? ''} onChange={(event) => onChange({ ...draft, jobManagerMemory: event.target.value })} placeholder={`继承 ${selectedCluster?.defaultJobManagerMemory || '1024Mi'}`} />
                <OptionalPositiveNumberField
                  label="JM CPU"
                  value={draft.jobManagerCpu}
                  onChange={(value) => onChange({ ...draft, jobManagerCpu: value })}
                  placeholder={`继承 ${selectedCluster?.defaultJobManagerCpu || 1}`}
                  resetKey={`${draft.jobName ?? 'new'}-${reservedK8sResourceEntries.length}`}
                />
                <Field label="TM 内存" value={draft.taskManagerMemory ?? ''} onChange={(event) => onChange({ ...draft, taskManagerMemory: event.target.value })} placeholder={`继承 ${selectedCluster?.defaultTaskManagerMemory || '1024Mi'}`} />
                <OptionalPositiveNumberField
                  label="TM CPU"
                  value={draft.taskManagerCpu}
                  onChange={(value) => onChange({ ...draft, taskManagerCpu: value })}
                  placeholder={`继承 ${selectedCluster?.defaultTaskManagerCpu || 1}`}
                  resetKey={`${draft.jobName ?? 'new'}-${reservedK8sResourceEntries.length}`}
                />
                <div className="col-span-2">
                  <Field label="TM Slots" type="number" value={draft.taskSlots ? String(draft.taskSlots) : ''} onChange={(event) => onChange({ ...draft, taskSlots: Number(event.target.value) || undefined })} placeholder={`继承 ${selectedCluster?.defaultTaskSlots || 1}`} />
                </div>
              </div>
            </div>
          </div>
        ) : null}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <FieldLabelWithHelp
              label="高级 Flink 配置"
              content="SQL SET 优先；SQL 未设置时使用上方配置和高级配置。"
            />
            <div className="flex rounded-lg border border-border bg-slate-50 p-0.5">
              {[
                { label: '可视化', value: 'visual' },
                { label: 'JSON', value: 'json' },
              ].map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setFlinkConfigMode(item.value as 'visual' | 'json')}
                  className={`h-6 rounded-md px-2 text-[11px] font-bold transition ${flinkConfigMode === item.value ? 'bg-white text-slate-900 shadow-sm' : 'text-muted-foreground hover:text-slate-700'}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-2 rounded-lg border border-border bg-white p-2.5">
            {draft.jobType === 'SQL' ? (
              <div className="text-[11px] leading-5 text-muted-foreground">
                <code className="font-bold text-slate-700">SQL SET</code> 优先；SQL 未设置时使用上方配置和高级配置。
              </div>
            ) : null}
            {reservedStandaloneEntries.length ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <div className="font-bold">检测到受控配置</div>
                <div className="mt-1 leading-5">
                  {reservedStandaloneEntries.map((entry) => `${entry.label}（${entry.key}）`).join('、')}
                </div>
                <div className="mt-1 text-amber-800">作业名称、运行模式和并行度由上方配置统一管理；TM Slots 是 Standalone 集群启动级配置。</div>
                <Button type="button" size="sm" variant="secondary" className="mt-2 h-7 px-2 text-xs" onClick={migrateReservedStandaloneConfig}>
                  迁移并清理配置
                </Button>
              </div>
            ) : null}
            {reservedK8sResourceEntries.length ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <div className="font-bold">检测到受控配置</div>
                <div className="mt-1 leading-5">
                  {reservedK8sResourceEntries.map((entry) => `${entry.label}（${entry.key}）`).join('、')}
                </div>
                <div className="mt-1 text-amber-800">{draft.executionMode === 'k8s-session' ? '作业名称、运行模式和并行度由上方配置管理；JM/TM 资源和 Slots 属于共享运行时，请移除这些高级配置。' : '作业名称、运行模式、并行度及运行资源由上方配置统一管理。'}</div>
                {draft.executionMode === 'k8s-application' ? <Button type="button" size="sm" variant="secondary" className="mt-2 h-7 px-2 text-xs" onClick={migrateReservedK8sResources}>
                  迁移并清理
                </Button> : null}
              </div>
            ) : null}
            {reservedK8sStorageEntries.length ? (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <div className="font-bold">检测到作业自定义 points 目录</div>
                <div className="mt-1 leading-5">
                  {reservedK8sStorageEntries.map((entry) => `${entry.label}（${entry.key}）`).join('、')}
                </div>
                <div className="mt-1 text-amber-800">K8s 作业由运行时基础目录自动生成作业独立路径。</div>
                <Button type="button" size="sm" variant="secondary" className="mt-2 h-7 px-2 text-xs" onClick={useK8sRuntimeStorage}>
                  使用运行时目录
                </Button>
              </div>
            ) : null}
            {flinkConfigMode === 'json' ? (
              <>
                <textarea
                  value={draft.flinkConfig ?? '{}'}
                  onChange={(event) => onChange({ ...draft, flinkConfig: event.target.value })}
                  placeholder={'{\n  "execution.checkpointing.interval": "30s",\n  "state.backend.type": "rocksdb",\n  "pipeline.operator-chaining": "true"\n}'}
                  rows={8}
                  className="min-h-40 w-full rounded-lg border border-border bg-white px-3 py-2.5 font-mono text-xs leading-5 outline-none transition focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
                />
                <div className="text-[11px] leading-5 text-muted-foreground">
                  配置会保存为作业级 flinkConfiguration。作业并行度请使用上方“并行度”；Standalone TM Slots 由运行时集群管理，K8s 基础资源由“运行资源”管理。
                </div>
              </>
            ) : (
              <>
                {flinkConfigState.invalid ? (
                  <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                    当前 Flink 配置不是合法 JSON 对象，可切到 JSON 修正，或重置后重新添加配置项。
                    <Button type="button" size="sm" variant="ghost" className="ml-2 h-6 px-2 text-xs" onClick={() => onChange({ ...draft, flinkConfig: '{}' })}>重置</Button>
                  </div>
                ) : null}
                {!flinkConfigState.invalid ? (
                  <div className="space-y-1.5">
                    {visualFlinkConfigEntries.length ? (
                      visualFlinkConfigEntries.map((entry, index) => (
                        <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)_2rem] gap-1.5">
                          <input
                            value={entry.key}
                            onChange={(event) => updateFlinkConfigEntry(index, { key: event.target.value })}
                            placeholder="配置键，例如 execution.checkpointing.interval"
                            className="h-8 min-w-0 rounded-md border border-border bg-white px-2 text-xs font-semibold outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
                          />
                          <input
                            value={entry.value}
                            onChange={(event) => updateFlinkConfigEntry(index, { value: event.target.value })}
                            placeholder="配置值，例如 30s"
                            className="h-8 min-w-0 rounded-md border border-border bg-white px-2 text-xs outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-8 w-8 p-0 text-rose-600"
                            aria-label="删除配置"
                            onClick={() => updateFlinkConfigEntries(visualFlinkConfigEntries.filter((_, currentIndex) => currentIndex !== index))}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ))
                    ) : (
                      <div className="rounded-md bg-slate-50 px-3 py-2 text-xs font-medium text-muted-foreground">
                        暂无作业级 Flink 配置。点击下方按钮添加配置项，或切换 JSON 粘贴整段配置。
                      </div>
                    )}
                    <Button type="button" size="sm" variant="ghost" className="h-8 px-2 text-xs" onClick={() => addFlinkConfigEntry()}>
                      <Plus className="h-3.5 w-3.5" />
                      添加自定义配置
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
        {draft.jobType === 'SQL' || draft.jobType === 'JAR' ? (
          <div>
            <FieldLabelWithHelp
              label="附加 JAR 依赖"
              content={!selectedCluster
                ? '请先选择 Flink 运行时；这里会按运行时类型和 Standalone 依赖处理方式展示可选依赖。'
                : isRuntimeManagedStandaloneRuntime
                ? '当前 Standalone 运行时为运行时级依赖处理，RayFlow 不会从这里提交附加 JAR。'
                : isSelectedK8sApplicationRuntime
                    ? '当前 K8s Application 运行时会把选中的依赖打入当前作业镜像。'
                : draft.jobType === 'JAR'
                  ? '主程序 JAR 请在作业定义中选择；这里仅声明连接器、驱动和扩展依赖。S3 等 Flink 文件系统 Plugin 属于运行时能力，不在这里选择。'
                  : '这里声明 SQL 使用的连接器、驱动、Catalog 和 UDF 等依赖。S3 等 Flink 文件系统 Plugin 属于运行时能力，不在这里选择。'}
            />
            <div className="mb-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-[11px] font-medium leading-5 text-sky-900">
              {dependencyUsageHint}
            </div>
            {paimonCdcPreset && !isRuntimeManagedStandaloneRuntime && selectedCluster ? (
                <Button type="button" size="sm" variant="secondary" className="mb-2 h-7 text-xs" onClick={applyPaimonCdcDependencies}>
                  应用 Paimon {paimonCdcPreset.label} 依赖
                </Button>
              ) : null}
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-border bg-white p-2">
              {!selectedCluster ? (
                <div className="px-2 py-2 text-xs font-medium text-muted-foreground">请先选择 Flink 运行时</div>
              ) : isRuntimeManagedStandaloneRuntime ? (
                <div className="px-2 py-2 text-xs font-medium text-muted-foreground">运行时级：Standalone 自行处理作业依赖，RayFlow 不提交附加 JAR</div>
              ) : selectableDependencyJarResources.length > 0 ? (
                selectableDependencyJarResources.map((resource) => {
                  const idValue = String(resource.id);
                  const checked = selectedDependencyIds.has(idValue);
                  return (
                    <label key={resource.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded border-border text-primary focus:ring-primary/20"
                        checked={checked}
                        disabled={!checked && !isFlinkJarCompatible(resource.compatibleFlinkVersion, selectedCluster?.flinkVersion)}
                        onChange={() => resource.id && toggleDependency(resource.id)}
                      />
                      <span className="min-w-0 flex-1 truncate">{resource.resourceName}</span>
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                        {flinkJarUsageLabel(resource.loadTarget)}
                      </span>
                      <span className="shrink-0 text-slate-400">{resource.resourceVersion ?? '1.0.0'}</span>
                      {!isFlinkJarCompatible(resource.compatibleFlinkVersion, selectedCluster?.flinkVersion) ? <span className="shrink-0 text-amber-700">旧引用不兼容：{resource.compatibleFlinkVersion}</span> : null}
                    </label>
                  );
                })
              ) : (
                <div className="px-2 py-2 text-xs font-medium text-muted-foreground">资源中心暂无启用的 JAR 资源</div>
              )}
            </div>
          </div>
        ) : null}
        </section>
      </div>
    </div>
  );
}
