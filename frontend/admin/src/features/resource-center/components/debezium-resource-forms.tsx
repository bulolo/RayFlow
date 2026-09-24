'use client';
import { debeziumConnectorTypeOptions } from './debezium-display';

import { Field, Modal, SelectField, Textarea } from '@/components/ui';
import {
  formatJsonObject,
  validateJsonObject,
  type DebeziumCdcJobFormState,
  type DebeziumConnectorFormState,
} from '@/features/resource-center/lib/resource-center-forms';
import type {
  DebeziumCdcJob,
  DebeziumCdcJobDeployment,
  DebeziumConnector,
} from '@/features/resource-center/types/debezium-connectors';
import { connectorClassDisplayName, deploymentStatusLabel } from './debezium-display';

export function DebeziumConnectorFormModal({
  disabled,
  form,
  onFormChange,
  onOpenChange,
  onSubmit,
  open,
  submitLabel,
  title,
}: {
  disabled?: boolean;
  form: DebeziumConnectorFormState;
  onFormChange: (form: DebeziumConnectorFormState) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const canSubmit = Boolean(form.connectorName.trim() && form.connectUrl.trim());

  return (
    <Modal
      disabled={disabled}
      submitDisabled={disabled || !canSubmit}
      onOpenChange={onOpenChange}
      open={open}
      submitLabel={submitLabel}
      title={title}
      onSubmit={onSubmit}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="服务名称"
          value={form.connectorName}
          onChange={(event) => onFormChange({ ...form, connectorName: event.target.value })}
          placeholder="connect-dev"
          required
          error={open && !form.connectorName.trim() ? '请输入服务名称' : undefined}
        />
        <Field
          label="Kafka Connect 地址"
          value={form.connectUrl}
          onChange={(event) => onFormChange({ ...form, connectUrl: event.target.value })}
          placeholder="http://kafka-connect:8083"
          required
          error={open && !form.connectUrl.trim() ? '请输入 Kafka Connect 地址' : undefined}
        />
        <Field
          label="Offset Storage Topic"
          value={form.offsetStorageTopic ?? ''}
          onChange={(event) => onFormChange({ ...form, offsetStorageTopic: event.target.value })}
          placeholder="offset.storage.topic"
        />
        <SelectField
          label="启用状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <Field
          label="描述"
          value={form.description ?? ''}
          onChange={(event) => onFormChange({ ...form, description: event.target.value })}
          placeholder="开发环境 Kafka Connect"
        />
      </div>
    </Modal>
  );
}

export function DebeziumCdcJobFormModal({
  disabled,
  form,
  onFormChange,
  onOpenChange,
  onSubmit,
  open,
  submitLabel,
  title,
}: {
  disabled?: boolean;
  form: DebeziumCdcJobFormState;
  onFormChange: (form: DebeziumCdcJobFormState) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const configError = open ? validateJsonObject(form.config) : undefined;
  const canSubmit = Boolean(
    form.jobName.trim() && form.connectorClass.trim() && form.config.trim() && !configError,
  );
  const selectedConnectorType =
    debeziumConnectorTypeOptions.find(
      (option) => option.connectorClass && option.connectorClass === form.connectorClass,
    )?.value ?? 'custom';

  return (
    <Modal
      disabled={disabled}
      size="xl"
      submitDisabled={disabled || !canSubmit}
      onOpenChange={onOpenChange}
      open={open}
      submitLabel={submitLabel}
      title={title}
      onSubmit={onSubmit}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <Field
          label="作业名称"
          value={form.jobName}
          onChange={(event) => onFormChange({ ...form, jobName: event.target.value })}
          placeholder="mysql-inventory"
          required
          error={open && !form.jobName.trim() ? '请输入部署作业名称' : undefined}
        />
        <SelectField
          label="连接器类型"
          value={selectedConnectorType}
          onValueChange={(value) => {
            const option = debeziumConnectorTypeOptions.find((item) => item.value === value);
            onFormChange({ ...form, connectorClass: option?.connectorClass ?? '' });
          }}
          required
          options={debeziumConnectorTypeOptions.map((option) => ({
            label: option.label,
            value: option.value,
          }))}
        />
        <div className="md:col-span-2">
          {selectedConnectorType === 'custom' ? (
            <Field
              label="自定义连接器类名"
              value={form.connectorClass}
              onChange={(event) => onFormChange({ ...form, connectorClass: event.target.value })}
              placeholder="io.debezium.connector.mysql.MySqlConnector"
              required
              error={open && !form.connectorClass.trim() ? '请输入连接器类名' : undefined}
            />
          ) : (
            <div className="rounded-lg border border-border-subtle bg-slate-50 px-3 py-2">
              <div className="text-xs font-bold text-muted-foreground">连接器驱动</div>
              <div className="mt-1 text-sm font-semibold text-slate-700">
                将使用 {connectorClassDisplayName(form.connectorClass)} Debezium 连接器
              </div>
            </div>
          )}
        </div>
        <SelectField
          label="作业状态"
          value={form.status}
          onValueChange={(value) => onFormChange({ ...form, status: value })}
          required
          options={[
            { label: '启用', value: 'ACTIVE' },
            { label: '停用', value: 'INACTIVE' },
          ]}
        />
        <Field
          label="描述"
          value={form.description ?? ''}
          onChange={(event) => onFormChange({ ...form, description: event.target.value })}
          placeholder="MySQL inventory 部署作业"
        />
        <div className="md:col-span-2">
          <Textarea
            className="min-h-72 font-mono text-xs"
            error={configError || (open && !form.config.trim() ? '请输入部署配置 JSON' : undefined)}
            hint="填写 Kafka Connect 的 config JSON 对象，不要包外层 { name, config }，也不需要写 name；连接器类型会由上方选择自动写入 connector.class。"
            label="部署配置 JSON（config）"
            onBlur={() => {
              if (!configError && form.config.trim()) {
                onFormChange({ ...form, config: formatJsonObject(form.config) });
              }
            }}
            onChange={(event) => onFormChange({ ...form, config: event.target.value })}
            required
            spellCheck={false}
            value={form.config}
          />
        </div>
      </div>
    </Modal>
  );
}

export function DeployCdcJobModal({
  connectorKeyword,
  connectors,
  disabled,
  job,
  mode,
  offsetStorageTopic,
  onClose,
  onConnectorChange,
  onConnectorKeywordChange,
  onModeChange,
  onOffsetStorageTopicChange,
  onSubmit,
  selectedConnectorId,
}: {
  connectorKeyword: string;
  connectors: DebeziumConnector[];
  disabled?: boolean;
  job: DebeziumCdcJob | null;
  mode: 'normal' | 'recovery' | 'initial' | 'reset-initial';
  offsetStorageTopic: string;
  onClose: () => void;
  onConnectorChange: (value: string) => void;
  onConnectorKeywordChange: (value: string) => void;
  onModeChange: (value: 'normal' | 'recovery' | 'initial' | 'reset-initial') => void;
  onOffsetStorageTopicChange: (value: string) => void;
  onSubmit: () => void;
  selectedConnectorId: string;
}) {
  const selectedConnector = connectors.find((connector) => String(connector.id) === selectedConnectorId);
  const resetTopic = offsetStorageTopic || selectedConnector?.offsetStorageTopic || '';

  return (
    <Modal
      disabled={disabled}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onSubmit={onSubmit}
      open={Boolean(job)}
      submitDisabled={disabled || !selectedConnectorId || (mode === 'reset-initial' && !resetTopic.trim())}
      submitLabel={mode === 'reset-initial' ? '重置并部署' : '部署'}
      title={`部署作业${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      <div className="grid gap-4">
        <Field
          label="搜索 Debezium 连接器"
          value={connectorKeyword}
          onChange={(event) => onConnectorKeywordChange(event.target.value)}
          placeholder="输入连接器名称或地址"
        />
        <SelectField
          label="目标 Debezium 连接器"
          value={selectedConnectorId}
          onValueChange={onConnectorChange}
          required
          options={connectors
            .filter((connector): connector is DebeziumConnector & { id: number } => Boolean(connector.id))
            .filter((connector) => String(connector.id) === selectedConnectorId ||
              `${connector.connectorName ?? ''} ${connector.connectUrl ?? ''}`
                .toLowerCase().includes(connectorKeyword.trim().toLowerCase()))
            .map((connector) => ({
              label: `${connector.connectorName} · ${connector.connectUrl}`,
              value: String(connector.id),
            }))}
        />
        <SelectField
          label="部署模式"
          value={mode}
          onValueChange={(value) =>
            onModeChange(value as 'normal' | 'recovery' | 'initial' | 'reset-initial')
          }
          options={[
            { label: '正常部署（使用配置中的 snapshot.mode）', value: 'normal' },
            { label: '恢复部署（schema_only_recovery）', value: 'recovery' },
            { label: '全量重跑（initial）', value: 'initial' },
            { label: '重置后全量重跑', value: 'reset-initial' },
          ]}
        />
        {mode === 'reset-initial' ? (
          <Field
            label="Offset Storage Topic"
            value={resetTopic}
            onChange={(event) => onOffsetStorageTopicChange(event.target.value)}
            placeholder="当前 Debezium 连接器的 offset.storage.topic"
            required
            error={!resetTopic.trim() ? '请先在 Debezium 连接器上配置 offset storage topic' : undefined}
          />
        ) : null}
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold leading-5 text-amber-800">
          部署后会在所选 Debezium 连接器上创建同名 connector；重置模式会先清除该连接器的 offset 和 schema
          history。
        </div>
      </div>
    </Modal>
  );
}

export function UninstallCdcJobModal({
  deployments,
  disabled,
  job,
  onClose,
  onConnectorChange,
  onSubmit,
  selectedConnectorId,
}: {
  deployments: Array<DebeziumCdcJobDeployment & { connectorId: number }>;
  disabled?: boolean;
  job: DebeziumCdcJob | null;
  onClose: () => void;
  onConnectorChange: (value: string) => void;
  onSubmit: () => void;
  selectedConnectorId: string;
}) {
  const selectedDeployment = deployments.find(
    (deployment) => String(deployment.connectorId) === selectedConnectorId,
  );

  return (
    <Modal
      disabled={disabled}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onSubmit={onSubmit}
      open={Boolean(job)}
      submitDisabled={disabled || !selectedConnectorId}
      submitLabel="卸载"
      title={`卸载部署作业${job?.jobName ? `：${job.jobName}` : ''}`}
    >
      <div className="grid gap-4">
        <SelectField
          label="要卸载的部署目标"
          value={selectedConnectorId}
          onValueChange={onConnectorChange}
          required
          options={deployments.map((deployment) => ({
            label: `${deployment.connectorName ?? deployment.connectUrl ?? '未知服务'} · ${deploymentStatusLabel(deployment.deploymentStatus)}`,
            value: String(deployment.connectorId),
          }))}
        />
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold leading-5 text-red-800">
          卸载会删除所选 Debezium Connect 服务上的远端 connector「
          {selectedDeployment?.remoteName ?? job?.jobName ?? ''}」，不会删除 RayFlow 内的部署作业。
        </div>
      </div>
    </Modal>
  );
}
