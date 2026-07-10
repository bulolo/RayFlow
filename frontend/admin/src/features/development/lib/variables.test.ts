import { describe, expect, it } from 'vitest';
import { extractSqlPlaceholders, renderSqlWithVariables } from '@/features/development/lib/variables';

describe('SQL variables', () => {
  it('extracts unique valid placeholders', () => {
    expect(extractSqlPlaceholders('SELECT ${table}, ${table}, ${env-name}, ${1bad}')).toEqual(['table', 'env-name']);
  });

  it('renders known variables and reports unresolved names', () => {
    expect(renderSqlWithVariables('SELECT * FROM ${table} WHERE env = ${env}', [
      { id: '1', name: 'table', value: 'events' },
    ])).toEqual({
      renderedSql: 'SELECT * FROM events WHERE env = ${env}',
      unresolved: ['env'],
    });
  });
});
