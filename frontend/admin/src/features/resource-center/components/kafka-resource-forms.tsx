'use client';

import { Field, Modal, SelectField, Textarea } from '@/components/ui';
import { validateJsonObject } from '@/features/resource-center/lib/resource-center-forms';
import { type KafkaClusterRequest } from '@/shared/api';

import { KafkaTopicForm } from '@/features/resource-center/types/kafka-resources';

export function KafkaClusterFormModal({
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
  form: KafkaClusterRequest;
  onFormChange: (form: KafkaClusterRequest) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const securityProtocol = form.securityProtocol || 'PLAINTEXT';
  const usesSasl = securityProtocol.startsWith('SASL_');
  const canSubmit = Boolean(form.clusterName.trim() && form.bootstrapServers.trim());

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
          label="集群名称"
          value={form.clusterName}
          onChange={(event) => onFormChange({ ...form, clusterName: event.target.value })}
          placeholder="kafka-prod"
          required
          error={open && !form.clusterName.trim() ? '请输入集群名称' : undefined}
        />
        <SelectField
          label="安全协议"
          value={securityProtocol}
          onValueChange={(value) => onFormChange({ ...form, securityProtocol: value })}
          required
          options={[
            { label: 'PLAINTEXT', value: 'PLAINTEXT' },
            { label: 'SSL', value: 'SSL' },
            { label: 'SASL_PLAINTEXT', value: 'SASL_PLAINTEXT' },
            { label: 'SASL_SSL', value: 'SASL_SSL' },
          ]}
        />
        <div className="md:col-span-2">
          <Field
            label="Bootstrap Servers"
            value={form.bootstrapServers}
            onChange={(event) => onFormChange({ ...form, bootstrapServers: event.target.value })}
            placeholder="broker-1:9092,broker-2:9092"
            required
            error={open && !form.bootstrapServers.trim() ? '请输入 Bootstrap Servers' : undefined}
          />
        </div>
        {usesSasl ? (
          <>
            <SelectField
              label="SASL 机制"
              value={form.saslMechanism || 'PLAIN'}
              onValueChange={(value) => onFormChange({ ...form, saslMechanism: value })}
              required
              options={[
                { label: 'PLAIN', value: 'PLAIN' },
                { label: 'SCRAM-SHA-256', value: 'SCRAM-SHA-256' },
                { label: 'SCRAM-SHA-512', value: 'SCRAM-SHA-512' },
              ]}
            />
            <Field
              label="用户名"
              value={form.username ?? ''}
              autoComplete="off"
              onChange={(event) => onFormChange({ ...form, username: event.target.value })}
              placeholder="kafka-user"
            />
            <Field
              label="密码"
              type="password"
              value={form.password ?? ''}
              autoComplete="new-password"
              onChange={(event) => onFormChange({ ...form, password: event.target.value })}
              placeholder="留空表示编辑时不修改"
            />
          </>
        ) : null}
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
        <div className="md:col-span-2">
          <Field
            label="描述"
            value={form.description ?? ''}
            onChange={(event) => onFormChange({ ...form, description: event.target.value })}
            placeholder="Kafka 集群连接资源"
          />
        </div>
      </div>
    </Modal>
  );
}

export function KafkaTopicFormModal({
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
  form: KafkaTopicForm;
  onFormChange: (form: KafkaTopicForm) => void;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  open: boolean;
  submitLabel: string;
  title: string;
}) {
  const partitionCount = Number(form.partitions);
  const replicationFactor = Number(form.replicationFactor);
  const configsError = validateJsonObject(form.configsJson);
  const canSubmit = Boolean(
    form.topicName.trim() && partitionCount > 0 && replicationFactor > 0 && !configsError,
  );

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
          label="Topic 名称"
          value={form.topicName}
          onChange={(event) => onFormChange({ ...form, topicName: event.target.value })}
          placeholder="ods.order.events"
          required
          error={open && !form.topicName.trim() ? '请输入 Topic 名称' : undefined}
        />
        <Field
          label="分区数"
          type="number"
          value={form.partitions ?? 1}
          onChange={(event) => onFormChange({ ...form, partitions: Number(event.target.value) })}
          min={1}
          required
          error={open && partitionCount <= 0 ? '请输入大于 0 的分区数' : undefined}
        />
        <Field
          label="副本数"
          type="number"
          value={form.replicationFactor ?? 1}
          onChange={(event) => onFormChange({ ...form, replicationFactor: Number(event.target.value) })}
          min={1}
          required
          error={open && replicationFactor <= 0 ? '请输入大于 0 的副本数' : undefined}
        />
        <div className="md:col-span-2">
          <Textarea
            error={open ? configsError : undefined}
            hint="可选，填写 Kafka Topic config JSON 对象，例如 retention.ms、cleanup.policy。"
            label="Topic 配置 JSON"
            onChange={(event) => onFormChange({ ...form, configsJson: event.target.value })}
            placeholder={'{\n  "retention.ms": "604800000",\n  "cleanup.policy": "delete"\n}'}
            value={form.configsJson}
          />
        </div>
      </div>
    </Modal>
  );
}
