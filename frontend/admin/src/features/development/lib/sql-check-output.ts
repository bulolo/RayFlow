import type { FlinkSqlValidateResponse } from '@/shared/api';

export function formatSqlCheckOutput(result: FlinkSqlValidateResponse) {
  const lines: string[] = [];
  lines.push(`SQL 检查${result.valid ? '通过' : '失败'}`);
  if (result.message) lines.push(result.message);
  lines.push(`语句数: ${result.statementCount ?? result.results?.length ?? 0}`);
  lines.push('');

  for (const item of result.results ?? []) {
    const parseOk = item.parseTrue ? '通过' : '失败';
    const explainOk = item.explainTrue ? '通过' : '失败';
    lines.push(`[#${item.index ?? '-'}] ${item.type ?? 'SQL'}  语法: ${parseOk}  逻辑: ${explainOk}  耗时: ${item.explainTimeMs ?? 0}ms`);
    if (item.sql) {
      lines.push('SQL:');
      lines.push(item.sql);
    }
    if (item.explain) {
      lines.push('Plan:');
      lines.push(item.explain);
    }
    if (item.error) {
      lines.push('Error:');
      lines.push(item.error);
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}
