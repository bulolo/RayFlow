import { describe, expect, it } from 'vitest';
import { flinkJobAlertRuleLabel, formatFlinkJobAlertRules } from '@/features/development/lib/job-alerts';

describe('Flink job alert labels', () => {
  it('describes failed rules as runtime errors including automatic restarts', () => {
    expect(flinkJobAlertRuleLabel('FAILED')).toBe('运行异常（含自动重启）');
  });

  it('formats configured rules consistently', () => {
    expect(formatFlinkJobAlertRules(['FAILED', 'FINISHED'])).toBe('运行异常（含自动重启）、运行完成');
    expect(formatFlinkJobAlertRules([])).toBe('未选择');
  });
});
