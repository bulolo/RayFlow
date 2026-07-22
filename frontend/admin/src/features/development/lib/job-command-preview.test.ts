import { describe, expect, it } from 'vitest';
import { buildSqlGatewayCommand } from '@/features/development/lib/job-command-preview';

describe('job command preview', () => {
  it('renders SQL variable placeholders as variable fragments', () => {
    const command = buildSqlGatewayCommand({
      jobName: 'ads-crm-company',
      jobType: 'SQL',
      submitType: 'SQL_GATEWAY',
      content: "SET 'execution.runtime-mode' = 'streaming';\n${PAIMON-CATALOG}\nCREATE TABLE sink (id BIGINT) WITH ('connector' = 'paimon');\nINSERT INTO sink SELECT * FROM src;",
    }, []);

    expect(command).toContain('替换变量 ${PAIMON-CATALOG} 后作为前置 SQL #2');
    expect(command).toContain("本作业示例：CREATE TABLE sink (id BIGINT) WITH ('connector' = 'paimon')");
    expect(command).not.toContain('EXECUTE ${PAIMON-CATALOG}');
    expect(command).not.toContain('APPLY VARIABLE fragment ${PAIMON-CATALOG}\nCREATE TABLE');
  });
});
