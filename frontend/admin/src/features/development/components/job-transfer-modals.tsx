'use client';

import { AlertTriangle, CheckCircle2, FileJson2, Loader2, Upload } from 'lucide-react';
import type {
  FlinkRuntimeResponse,
  JobCopyRequest,
  JobExportDocument,
  JobImportValidationResponse,
  JobResponse,
  NotificationChannelResponse,
  ServerConnectionResponse,
  DataSourceConnectionResponse,
  DataSourceReference,
} from '@/shared/api';
import { Field, Modal, SelectField } from '@/components/ui';
import { DEFAULT_JOB_GROUP, normalizeGroupPath } from '@/features/development/lib/job-groups';
import { dataSourceTypeLabel } from '@/features/resource-center/components/data-source-form';
import { databaseImportKey, type ImportGroupMode } from '@/features/development/hooks/use-development-job-transfer';
import { jobNameError } from '@/features/development/lib/job-name';

export function JobTransferModals({
  clusterList,
  copyDraft,
  copyOpen,
  copyPending,
  copySource,
  importError,
  importFileName,
  importGroupMode,
  groupOptions,
  importOpen,
  importPending,
  importAlertMappings,
  importAlertNames,
  importRuntimeMappings,
  importRuntimeNames,
  importDatabaseMappings,
  importDatabaseReferences,
  importServerMappings,
  importServerNames,
  serverConnections,
  databaseConnections,
  importSourceDocument,
  importTargetGroup,
  importValidation,
  notificationChannels,
  onCopyDraftChange,
  onCopyOpenChange,
  onCopySubmit,
  onImportFile,
  onImportOpenChange,
  onImportGroupModeChange,
  onImportAlertMappingChange,
  onImportRuntimeMappingChange,
  onImportDatabaseMappingChange,
  onImportServerMappingChange,
  onImportTargetGroupChange,
  onImportSubmit,
  validateImportPending,
}: {
  clusterList: FlinkRuntimeResponse[];
  copyDraft: JobCopyRequest;
  copyOpen: boolean;
  copyPending: boolean;
  copySource: JobResponse | null;
  importError: string;
  importFileName: string;
  importGroupMode: ImportGroupMode;
  groupOptions: string[];
  importOpen: boolean;
  importPending: boolean;
  importAlertMappings: Record<string, number>;
  importAlertNames: string[];
  importRuntimeMappings: Record<string, number>;
  importRuntimeNames: string[];
  importDatabaseMappings: Record<string, number>;
  importDatabaseReferences: DataSourceReference[];
  importServerMappings: Record<string, number>;
  importServerNames: string[];
  serverConnections: ServerConnectionResponse[];
  databaseConnections: DataSourceConnectionResponse[];
  importSourceDocument: JobExportDocument | null;
  importTargetGroup: string;
  importValidation: JobImportValidationResponse | null;
  notificationChannels: NotificationChannelResponse[];
  onCopyDraftChange: (value: JobCopyRequest) => void;
  onCopyOpenChange: (open: boolean) => void;
  onCopySubmit: () => Promise<void>;
  onImportFile: (file?: File) => Promise<void>;
  onImportOpenChange: (open: boolean) => void;
  onImportGroupModeChange: (value: ImportGroupMode) => Promise<void>;
  onImportAlertMappingChange: (sourceChannelName: string, channelId?: number) => Promise<void>;
  onImportRuntimeMappingChange: (sourceRuntimeName: string, clusterId?: number) => Promise<void>;
  onImportDatabaseMappingChange: (sourceConnectionName: string, connectionId?: number) => Promise<void>;
  onImportServerMappingChange: (sourceConnectionName: string, connectionId?: number) => Promise<void>;
  onImportTargetGroupChange: (value: string) => Promise<void>;
  onImportSubmit: () => Promise<void>;
  validateImportPending: boolean;
}) {
  return (
    <>
      <Modal
        open={copyOpen}
        onOpenChange={onCopyOpenChange}
        onSubmit={onCopySubmit}
        title="复制作业"
        description={`复制「${copySource?.jobName ?? '-'}」的定义，不包含运行状态、版本和执行历史。`}
        submitLabel="复制"
        disabled={copyPending}
        submitDisabled={copyPending || Boolean(jobNameError(copyDraft.jobName))}
        size="compact"
      >
        <div className="grid gap-4">
          <Field
            label="作业名称"
            value={copyDraft.jobName ?? ''}
            onChange={(event) => onCopyDraftChange({ ...copyDraft, jobName: event.target.value })}
            required
            error={jobNameError(copyDraft.jobName)}
          />
          <SelectField
            label="所属目录"
            value={copyDraft.jobGroup ?? ''}
            onValueChange={(value) => onCopyDraftChange({ ...copyDraft, jobGroup: value })}
            options={[{ label: '未分组', value: '' }, ...groupOptions.map((group) => ({ label: group, value: group }))]}
          />
          <Field
            label="标签"
            placeholder="多个标签以逗号分隔"
            value={copyDraft.jobTags ?? ''}
            maxLength={512}
            onChange={(event) => onCopyDraftChange({ ...copyDraft, jobTags: event.target.value })}
          />
        </div>
      </Modal>

      <Modal
        open={importOpen}
        onOpenChange={onImportOpenChange}
        onSubmit={onImportSubmit}
        title="导入作业"
        description="支持 RayFlowFlinkJobs schemaVersion 2、3，单次最多 100 个作业、2 MB。"
        submitLabel="确认导入"
        disabled={importPending}
        submitDisabled={importPending || validateImportPending || !importValidation?.valid}
        size="lg"
      >
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <SelectField
              label="目录处理"
              value={importGroupMode}
              onValueChange={(value) => void onImportGroupModeChange(value as ImportGroupMode)}
              options={[
                { label: '保留源目录结构', value: 'PRESERVE' },
                { label: '指定导入位置', value: 'TARGET' },
              ]}
            />
            {importGroupMode === 'TARGET' ? (
              <SelectField
                label="导入位置"
                value={importTargetGroup || DEFAULT_JOB_GROUP}
                onValueChange={(value) => void onImportTargetGroupChange(value === DEFAULT_JOB_GROUP ? '' : value)}
                options={[
                  { label: '根目录（未分组）', value: DEFAULT_JOB_GROUP },
                  ...groupOptions.map((group) => ({ label: group, value: group })),
                ]}
              />
            ) : null}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">
            {importGroupMode === 'PRESERVE'
              ? '将沿用导出文件中的目录路径，目标环境会据此展示相同目录结构。'
              : `所有导入作业将放入${importTargetGroup ? `「${importTargetGroup}」` : '根目录'}，不会创建源环境目录。`}
          </p>

          <label className="flex cursor-pointer items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-7 text-sm font-semibold text-slate-600 transition hover:border-primary/50 hover:bg-primary/5">
            {validateImportPending ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : <Upload className="h-5 w-5 text-primary" />}
            <span>{importFileName || '选择 .json 文件'}</span>
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              disabled={importPending || validateImportPending}
              onChange={(event) => void onImportFile(event.target.files?.[0])}
            />
          </label>

          {Array.isArray(importSourceDocument?.jobs) && importSourceDocument.jobs.length > 0 ? (
            <section aria-label="源目录结构" className="overflow-hidden rounded-xl border border-border-subtle">
              <div className="border-b border-border-subtle bg-slate-50 px-4 py-3">
                <div className="text-sm font-bold text-foreground">源目录结构</div>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  {importGroupMode === 'PRESERVE'
                    ? '以下为导出文件中各作业的完整目录路径，导入后将保留这些路径。'
                    : '以下为源目录；导入后所有作业将统一放入指定位置。'}
                </p>
              </div>
              <div className="max-h-48 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-4 py-2 font-medium">源目录路径</th>
                      <th scope="col" className="px-4 py-2 font-medium">作业名称</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {importSourceDocument.jobs.map((job, index) => (
                      <tr key={index}>
                        <td className="break-all px-4 py-2 text-muted-foreground">
                          {normalizeGroupPath(typeof job?.jobGroup === 'string' ? job.jobGroup : '') || '根目录（未分组）'}
                        </td>
                        <td className="break-all px-4 py-2 text-foreground">
                          {typeof job?.jobName === 'string' && job.jobName ? job.jobName : `作业 ${index + 1}`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {importError ? (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {importError}
            </div>
          ) : null}

          {importValidation ? (
            <div className="overflow-hidden rounded-xl border border-border-subtle">
              <div className="flex items-center justify-between border-b border-border-subtle bg-slate-50 px-4 py-3">
                <span className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <FileJson2 className="h-4 w-4 text-primary" />
                  导入预检
                </span>
                <span className={`text-xs font-bold ${importValidation.valid ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {importValidation.valid ? '校验通过' : '需要修复'}
                </span>
              </div>
              <div className="max-h-72 divide-y divide-border-subtle overflow-y-auto">
                {(importValidation.items ?? []).map((item) => (
                  <div key={`${item.index}-${item.jobName}`} className="px-4 py-3">
                    <div className="flex items-start gap-2">
                      {(item.errors ?? []).length ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                      ) : (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-foreground">
                          <span>{item.jobName || `作业 ${Number(item.index ?? 0) + 1}`}</span>
                          {item.resolvedJobName && item.resolvedJobName !== item.jobName ? (
                            <span className="text-xs font-semibold text-amber-600">→ {item.resolvedJobName}</span>
                          ) : null}
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {(importSourceDocument?.jobs?.[Number(item.index ?? -1)]?.dataSource || importSourceDocument?.jobs?.[Number(item.index ?? -1)]?.starRocks) ? '数据库连接' : '运行时'}：{item.clusterName || '未匹配'}
                        </div>
                        {(item.errors ?? []).map((message) => <div key={message} className="mt-1 text-xs text-rose-600">{message}</div>)}
                        {(item.warnings ?? []).map((message) => <div key={message} className="mt-1 text-xs text-amber-600">{message}</div>)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {importRuntimeNames.length ? (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
              <div>
                <div className="text-sm font-bold text-amber-900">调整运行时映射</div>
                <p className="mt-1 text-xs leading-5 text-amber-700">选择当前工作空间中的目标运行时后会立即重新预检；同名源运行时会统一替换。</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {importRuntimeNames.map((sourceName) => (
                  <SelectField
                    key={sourceName}
                    label={`源运行时：${sourceName}`}
                    value={String(importRuntimeMappings[sourceName] ?? '__unmapped__')}
                    onValueChange={(value) => void onImportRuntimeMappingChange(
                      sourceName,
                      value === '__unmapped__' ? undefined : Number(value),
                    )}
                    options={[
                      { label: '请选择目标运行时', value: '__unmapped__' },
                      ...clusterList.filter((runtime) => runtime.id).map((runtime) => ({
                        label: runtime.clusterName || `运行时 ${runtime.id}`,
                        value: String(runtime.id),
                      })),
                    ]}
                    disabled={validateImportPending}
                  />
                ))}
              </div>
            </div>
          ) : null}

          {importServerNames.length ? (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
              <div>
                <div className="text-sm font-bold text-amber-900">调整服务器连接映射</div>
                <p className="mt-1 text-xs leading-5 text-amber-700">为 Shell 作业选择当前工作空间中的目标服务器连接；同名连接默认沿用，也可以改选，之后会立即重新预检。</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {importServerNames.map((sourceName) => {
                  const sameName = serverConnections.find((connection) => connection.connectionName === sourceName);
                  const sameNameValue = sameName ? '__same_name__' : '__unmapped__';
                  const mappedId = importServerMappings[sourceName];
                  return (
                    <SelectField
                      key={sourceName}
                      label={`源服务器连接：${sourceName}`}
                      value={String(mappedId && mappedId !== sameName?.id ? mappedId : sameNameValue)}
                      onValueChange={(value) => void onImportServerMappingChange(
                        sourceName,
                        value === '__unmapped__' || value === '__same_name__' ? undefined : Number(value),
                      )}
                      options={[
                        {
                          label: sameName
                            ? `沿用同名连接 · ${sameName.username || ''}@${sameName.host || ''}:${sameName.port || ''}`
                            : '请选择目标服务器连接',
                          value: sameNameValue,
                        },
                        ...serverConnections.filter((connection) => connection.id && connection.id !== sameName?.id).map((connection) => ({
                          label: `${connection.connectionName || `服务器连接 ${connection.id}`} · ${connection.username || ''}@${connection.host || ''}:${connection.port || ''}`,
                          value: String(connection.id),
                        })),
                      ]}
                      disabled={validateImportPending}
                    />
                  );
                })}
              </div>
            </div>
          ) : null}

          {importAlertNames.length ? (
            <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/60 p-4">
              <div>
                <div className="text-sm font-bold text-sky-900">调整告警渠道映射</div>
                <p className="mt-1 text-xs leading-5 text-sky-700">可改绑到当前工作空间的启用渠道；不选择时将按“不绑定”导入。</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {importAlertNames.map((sourceName) => (
                  <SelectField
                    key={sourceName}
                    label={`源告警渠道：${sourceName}`}
                    value={String(importAlertMappings[sourceName] ?? '__unbound__')}
                    onValueChange={(value) => void onImportAlertMappingChange(
                      sourceName,
                      value === '__unbound__' ? undefined : Number(value),
                    )}
                    options={[
                      { label: '不绑定（默认）', value: '__unbound__' },
                      ...notificationChannels.filter((channel) => channel.id && channel.enabled !== false).map((channel) => ({
                        label: channel.name || `告警渠道 ${channel.id}`,
                        value: String(channel.id),
                      })),
                    ]}
                    disabled={validateImportPending}
                  />
                ))}
              </div>
            </div>
          ) : null}

          {importDatabaseReferences.length ? (
            <div className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/60 p-4">
              <div>
                <div className="text-sm font-bold text-sky-900">调整数据库连接映射</div>
                <p className="mt-1 text-xs leading-5 text-sky-700">同类型、同名的连接会自动匹配。请选择目标工作空间中数据库类型相同的连接。</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {importDatabaseReferences.map((reference) => {
                  const key = databaseImportKey(reference);
                  return <SelectField
                    key={key}
                    label={`${dataSourceTypeLabel(reference.engine)} · ${reference.name}`}
                    value={String(importDatabaseMappings[key] ?? '__unmapped__')}
                    onValueChange={(value) => void onImportDatabaseMappingChange(
                      key,
                      value === '__unmapped__' ? undefined : Number(value),
                    )}
                    options={[
                      { label: '请选择目标连接', value: '__unmapped__' },
                      ...databaseConnections.filter((connection) => connection.id && connection.engine === reference.engine
                        && (connection.engine === 'STARROCKS' || connection.status !== 'INACTIVE')).map((connection) => ({
                        label: `${connection.connectionName || `连接 ${connection.id}`} · ${connection.address || ''}:${connection.port || ''}`,
                        value: String(connection.id),
                      })),
                    ]}
                    disabled={validateImportPending}
                  />
                })}
              </div>
            </div>
          ) : null}

          <div className="space-y-1 text-xs leading-5 text-muted-foreground">
            <p>导入后会创建新的未发布草稿，需在当前环境重新发布后上线；不会导入运行状态、发布版本、镜像、保存点、执行记录或日志。</p>
            <p>Flink 运行时、服务器连接、数据库连接和告警渠道无法匹配时，可在预检中选择目标。依赖 JAR 和主 JAR 缺失仍会阻止导入。</p>
            <p>JSON 中的 SQL、参数和 Flink 配置属于作业定义，可能包含敏感信息，请通过变量或密钥管理避免写入明文凭据。</p>
          </div>
        </div>
      </Modal>
    </>
  );
}
