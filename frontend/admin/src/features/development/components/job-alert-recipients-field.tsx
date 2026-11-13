'use client';

import { Field } from '@/components/ui';

export function JobAlertRecipientsField({ channelType, value, onChange }: {
  channelType?: string;
  value?: string;
  onChange: (value: string) => void;
}) {
  if (!channelType || channelType === 'inapp') return null;
  const identity = channelType === 'feishu' ? '飞书 Open ID / User ID'
    : channelType === 'dingtalk' ? '钉钉手机号或 User ID' : channelType === 'wecom' ? '企业微信 User ID' : '接收人标识';
  return <Field
    label="@ 谁"
    value={value ?? ''}
    onChange={(event) => onChange(event.target.value)}
    maxLength={2048}
    placeholder={`填写${identity}，多人用逗号分隔`}
    hint="多人用逗号分隔，无需输入 @；留空不 @，最多 50 人。请填写所在群成员的渠道标识。"
  />;
}
