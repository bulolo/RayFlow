import { describe, expect, it } from 'vitest';
import type { FlinkJobExecutionResponse } from '@/shared/api';
import {
  buildExecutionOutputText,
  buildSqlPreviewOutputText,
  executionErrorLabel,
  executionLogLabel,
  executionStageLabel,
  isActiveExecutionStatus,
} from '@/features/development/lib/job-executions';

describe('development job execution errors', () => {
  it('labels failures before a Flink job exists as RayFlow submission errors', () => {
    const row = {
      status: 'FAILED',
      errorLog: 'SELECT cannot be submitted as a long-running job',
    } as FlinkJobExecutionResponse;

    expect(executionErrorLabel(row)).toBe('RayFlow 提交错误');
    expect(buildExecutionOutputText(row)).toContain('==== RayFlow 提交错误 ====');
  });

  it('labels failures with a Flink job id as Flink errors', () => {
    const row = {
      status: 'FAILED',
      flinkJobId: 'flink-job-1',
      errorLog: 'Task failed',
    } as FlinkJobExecutionResponse;

    expect(executionErrorLabel(row)).toBe('Flink 错误');
    expect(buildExecutionOutputText(row)).toContain('==== Flink 错误 ====');
  });

  it('builds preview output without reusing draft execution errors', () => {
    const output = buildSqlPreviewOutputText({
      jobId: 'preview-job-1',
      status: 'RUNNING',
      eventCount: 29,
      data: [{ id: 1 }],
      changeLog: [{ __op: '+I' }],
      message: '运行中，已接收 29 个变更事件',
    });

    expect(output).toContain('==== RayFlow 调试预览输出 ====');
    expect(output).toContain('[Preview] eventCount=29');
    expect(output).not.toContain('提交错误');
  });

  it('uses a neutral log heading for non-failed executions', () => {
    const row = { status: 'RUNNING', flinkJobId: 'flink-job-1' } as FlinkJobExecutionResponse;
    expect(executionLogLabel(row)).toBe('运行日志');
    expect(buildExecutionOutputText(row)).toContain('==== 运行日志 ====');
  });

  it('treats automatic restart as an active execution stage', () => {
    const row = { status: 'RESTARTING', flinkJobId: 'flink-job-1' } as FlinkJobExecutionResponse;
    expect(isActiveExecutionStatus(row.status)).toBe(true);
    expect(executionStageLabel(row)).toBe('Flink 自动重启中');
  });
});
