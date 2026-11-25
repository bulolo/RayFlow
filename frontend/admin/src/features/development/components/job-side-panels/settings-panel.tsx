'use client';

import { Field, SelectField } from '@/components/ui';
import { FlinkSettingsPanel } from './flink-settings-panel';
import { ShellSettingsPanel } from './shell-settings-panel';
import { StarRocksSqlSettingsPanel } from './starrocks-sql-settings-panel';
import { JobBasicSettingsFields, SettingsSectionTitle, type SettingsPanelProps } from './settings-panel-shared';

function FlinkUdfSettingsPanel({ clusterList, draft, groupOptions, onChange }: SettingsPanelProps) {
  const selectedRuntime = clusterList.find((cluster) => cluster.id === draft.clusterId);
  const functionName = draft.udfFunctionName || 'my_function';
  const className = draft.mainClass || 'com.example.MyFunction';
  const sampleCall = draft.udfFunctionName === 'learning_text_transform'
    ? `${functionName}('TRIM', '  RayFlow  ')`
    : `${functionName}('  RayFlow  ')`;

  return (
    <div className="space-y-4">
      <SettingsSectionTitle>基础信息</SettingsSectionTitle>
      <JobBasicSettingsFields draft={draft} groupOptions={groupOptions} onChange={onChange} tagPlaceholder="udf, string" />
      <SettingsSectionTitle>函数配置</SettingsSectionTitle>
      <Field
        label="SQL 函数名"
        value={draft.udfFunctionName ?? ''}
        onChange={(event) => onChange({ ...draft, udfFunctionName: event.target.value })}
        placeholder="my_text_transform"
        required
      />
      <Field
        label="Java 类全名"
        value={draft.mainClass ?? ''}
        onChange={(event) => onChange({ ...draft, mainClass: event.target.value })}
        placeholder="com.example.MyFunction"
        required
      />
      <SelectField
        label="Flink 运行时"
        value={String(draft.clusterId ?? '')}
        onValueChange={(value) => onChange({ ...draft, clusterId: Number(value) || undefined })}
        options={[
          { label: '选择 Flink 运行时', value: '' },
          ...clusterList.map((cluster) => ({ label: cluster.clusterName ?? '-', value: String(cluster.id ?? '') })),
        ]}
        required
        error={!draft.clusterId ? '请选择 Flink 运行时' : undefined}
      />
      <div className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-[11px] leading-5 text-violet-900">
        发布时按所选运行时版本编译 Java 源码；调试通过 SQL Gateway 加载已发布版本。{selectedRuntime?.flinkVersion ? ` 当前运行时：Flink ${selectedRuntime.flinkVersion}。` : ''}
      </div>
      <div className="rounded-lg border border-border-subtle bg-white p-3 text-xs leading-5 text-muted-foreground">
        <div className="mb-1 font-semibold text-foreground">使用流程</div>
        <ol className="list-decimal space-y-1 pl-4">
          <li>保存并发布 UDF，平台编译源码并生成版本化 JAR。</li>
          <li>点编辑器工具栏的试运行，可直接测试已发布版本；平台会自动加载 JAR。</li>
          <li>在 Flink SQL 作业的作业配置中添加这个 UDF JAR 依赖，再注册并调用函数。</li>
        </ol>
        <pre className="mt-2 overflow-x-auto rounded-md bg-slate-50 p-2 font-mono text-[11px] leading-4 text-slate-700">CREATE TEMPORARY FUNCTION {functionName} AS &apos;{className}&apos;;{'\n'}SELECT {sampleCall};</pre>
      </div>
    </div>
  );
}

export function SettingsPanel(props: SettingsPanelProps) {
  if (props.draft.jobType === 'FLINK_UDF') return <FlinkUdfSettingsPanel {...props} />;
  if (props.draft.jobType === 'SHELL') return <ShellSettingsPanel {...props} />;
  if (props.draft.jobType === 'STARROCKS_SQL') return <StarRocksSqlSettingsPanel {...props} />;
  return <FlinkSettingsPanel {...props} />;
}
