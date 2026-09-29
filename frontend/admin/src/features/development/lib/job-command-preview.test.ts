import { describe, expect, it } from 'vitest';
import { buildSqlGatewayCommand, findLastSqlSetValue, getSqlRuntimeModeWarning, replaceLastSqlRuntimeMode } from '@/features/development/lib/job-command-preview';

describe('job command preview', () => {
  it('renders SQL variable placeholders as variable fragments', () => {
    const command = buildSqlGatewayCommand({
      jobName: 'ads-crm-company',
      description: '',
      jobTags: '',
      jobType: 'SQL',
      submitType: 'SQL_GATEWAY',
      content: "SET 'execution.runtime-mode' = 'streaming';\n${PAIMON-CATALOG}\nCREATE TABLE sink (id BIGINT) WITH ('connector' = 'paimon');\nINSERT INTO sink SELECT * FROM src;",
    }, []);

    expect(command).toContain('替换变量 ${PAIMON-CATALOG} 后作为前置 SQL #2');
    expect(command).toContain("本作业示例：CREATE TABLE sink (id BIGINT) WITH ('connector' = 'paimon')");
    expect(command).not.toContain('EXECUTE ${PAIMON-CATALOG}');
    expect(command).not.toContain('APPLY VARIABLE fragment ${PAIMON-CATALOG}\nCREATE TABLE');
  });

  it('finds the last executable SET value and ignores comments', () => {
    const sql = `
      -- SET 'execution.runtime-mode' = 'batch';
      SET 'execution.runtime-mode' = 'streaming';
      /* SET 'execution.runtime-mode' = 'streaming'; */
      SET \`execution.runtime-mode\` = 'BATCH';
    `;

    expect(findLastSqlSetValue(sql, 'execution.runtime-mode')).toBe('BATCH');
    expect(getSqlRuntimeModeWarning(sql, 'STREAMING')).toBe(
      'SQL SET 为“批处理”，请将运行模式同步为“批处理”后再保存。',
    );
    expect(getSqlRuntimeModeWarning(sql, 'BATCH')).toBeUndefined();
    const updated = replaceLastSqlRuntimeMode(sql, 'STREAMING') ?? '';
    expect(updated).toContain("SET `execution.runtime-mode` = 'STREAMING'");
    expect(updated).toContain("-- SET 'execution.runtime-mode' = 'batch';");
  });
});
