export type NotificationChannelType = 'feishu' | 'webhook' | 'dingtalk' | 'wecom' | 'inapp';
export type AlertColumnFilterOption = { key: string; label: string };

export const CHANNEL_META: Record<NotificationChannelType, {
  label: string;
  hint: string;
  hasSecret: boolean;
  needsUrl: boolean;
}> = {
  feishu: { label: '飞书', hint: '飞书群自定义机器人的 Webhook 地址', hasSecret: false, needsUrl: true },
  webhook: { label: '通用 Webhook', hint: '任意接收 JSON 的 HTTP 地址', hasSecret: false, needsUrl: true },
  dingtalk: { label: '钉钉', hint: '钉钉群机器人 Webhook，可选加签 secret', hasSecret: true, needsUrl: true },
  wecom: { label: '企业微信', hint: '企业微信群机器人的 Webhook 地址', hasSecret: false, needsUrl: true },
  inapp: { label: '站内通知', hint: '控制台内实时提示，无需填写地址', hasSecret: false, needsUrl: false },
};

export const deliveryChannelTypeOptions: AlertColumnFilterOption[] = [
  { key: 'all', label: '全部' },
  { key: 'inapp', label: '站内通知' },
  { key: 'wecom', label: '企业微信' },
  { key: 'dingtalk', label: '钉钉' },
  { key: 'feishu', label: '飞书' },
  { key: 'webhook', label: 'Webhook' },
];

export const deliverySourceTypeOptions: AlertColumnFilterOption[] = [
  { key: 'all', label: '全部' },
  { key: 'FLINK_JOB', label: 'Flink 作业' },
  { key: 'DB_SQL_JOB', label: 'DB SQL 作业' },
  { key: 'SCHEDULER_WORKFLOW', label: '工作流' },
  { key: 'CHANNEL_TEST', label: '渠道测试' },
];

export const deliveryStatusOptions: AlertColumnFilterOption[] = [
  { key: 'all', label: '全部' },
  { key: 'SUCCESS', label: '发送成功' },
  { key: 'PENDING', label: '发送中' },
  { key: 'FAILED', label: '发送失败' },
];

export const deliveryReadStatusOptions: AlertColumnFilterOption[] = [
  { key: 'all', label: '全部' },
  { key: 'unread', label: '未读' },
  { key: 'read', label: '已读' },
];

export function normalizeChannelType(type?: string): NotificationChannelType {
  return type && type in CHANNEL_META ? type as NotificationChannelType : 'feishu';
}

export function channelTypeLabel(type?: string) {
  return CHANNEL_META[normalizeChannelType(type)].label;
}

export function sourceTypeLabel(type?: string) {
  const labels: Record<string, string> = {
    CHANNEL_TEST: '渠道测试',
    FLINK_JOB: 'Flink 作业',
    DB_SQL_JOB: 'DB SQL 作业',
    STARROCKS_SQL_JOB: 'DB SQL 作业',
    SCHEDULER_WORKFLOW: '工作流',
  };
  return type ? labels[type] ?? type : '系统通知';
}

export function deliveryStatusMeta(status?: string) {
  if (status === 'FAILED') return { label: '发送失败', tone: 'danger' as const };
  if (status === 'PENDING') return { label: '发送中', tone: 'warning' as const };
  return { label: '发送成功', tone: 'success' as const };
}
