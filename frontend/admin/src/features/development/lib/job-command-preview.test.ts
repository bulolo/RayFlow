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

    expect(command).toContain('APPLY VARIABLE ${PAIMON-CATALOG} -> 前置语句 #2;');
    expect(command).not.toContain('EXECUTE ${PAIMON-CATALOG}');
    expect(command).not.toContain('APPLY VARIABLE fragment ${PAIMON-CATALOG}\nCREATE TABLE');
  });
});
