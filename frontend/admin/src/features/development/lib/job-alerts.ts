export const FLINK_JOB_ALERT_RULE_OPTIONS = [
  { compactLabel: '异常/重启', label: '运行异常（含自动重启）', value: 'FAILED' },
  { compactLabel: '取消', label: '作业取消', value: 'CANCELED' },
  { compactLabel: '完成', label: '运行完成', value: 'FINISHED' },
] as const;

const ALERT_RULE_LABELS: Record<string, string> = Object.fromEntries(
  FLINK_JOB_ALERT_RULE_OPTIONS.map((option) => [option.value, option.label]),
);
const ALERT_RULE_COMPACT_LABELS: Record<string, string> = Object.fromEntries(
  FLINK_JOB_ALERT_RULE_OPTIONS.map((option) => [option.value, option.compactLabel]),
);

export function flinkJobAlertRuleLabel(rule: string) {
  return ALERT_RULE_LABELS[rule] ?? rule;
}

export function flinkJobAlertRuleCompactLabel(rule: string) {
  return ALERT_RULE_COMPACT_LABELS[rule] ?? rule;
}

export function formatFlinkJobAlertRules(rules: Iterable<string>) {
  const labels = Array.from(rules, flinkJobAlertRuleLabel);
  return labels.length ? labels.join('、') : '未选择';
}
