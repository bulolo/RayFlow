import type { FlinkRuntimeResponse, JobRequest } from '@/shared/api';
import { Field, SelectField } from '@/components/ui';
import { jobNameError } from '@/features/development/lib/job-name';

export type SettingsPanelProps = {
  clusterList: FlinkRuntimeResponse[];
  draft: JobRequest;
  groupOptions: string[];
  onChange: (value: JobRequest) => void;
};

export function SettingsSectionTitle({ children }: { children: string }) {
  return (
    <div className="border-b border-border-subtle pb-1 text-xs font-bold text-muted-foreground">
      {children}
    </div>
  );
}

export function JobBasicSettingsFields({
  draft,
  groupOptions,
  onChange,
  tagPlaceholder,
}: Pick<SettingsPanelProps, 'draft' | 'groupOptions' | 'onChange'> & { tagPlaceholder: string }) {
  return (
    <>
      <Field
        label="作业名称"
        value={draft.jobName ?? ''}
        onChange={(event) => onChange({ ...draft, jobName: event.target.value })}
        required
        error={jobNameError(draft.jobName)}
      />
      <SelectField
        label="所属目录"
        value={draft.jobGroup ?? ''}
        onValueChange={(value) => onChange({ ...draft, jobGroup: value })}
        options={[{ label: '未分组', value: '' }, ...groupOptions.map((group) => ({ label: group, value: group }))]}
      />
      <Field
        label="标签"
        placeholder={tagPlaceholder}
        value={draft.jobTags ?? ''}
        onChange={(event) => onChange({ ...draft, jobTags: event.target.value })}
      />
      <Field
        label="描述"
        value={draft.description ?? ''}
        onChange={(event) => onChange({ ...draft, description: event.target.value })}
      />
      <Field
        label="文档链接"
        placeholder="例如：https://docs.example.com/job-doc"
        value={draft.docUrl ?? ''}
        onChange={(event) => onChange({ ...draft, docUrl: event.target.value })}
      />
      {draft.jobType === 'SQL' ? (
        <label className="flex cursor-pointer items-start gap-2 rounded-md border border-border-subtle bg-white px-3 py-2 text-xs">
          <input
            type="checkbox"
            className="mt-0.5 accent-blue-600"
            checked={draft.generateLineage ?? true}
            onChange={(event) => onChange({ ...draft, generateLineage: event.target.checked })}
          />
          <span>
            <span className="font-medium text-foreground">生成血缘关系</span>
            <span className="mt-0.5 block text-muted-foreground">点击插件卡片的“生成”时包含此作业</span>
          </span>
        </label>
      ) : null}
    </>
  );
}
