import { describe, expect, it } from 'vitest';
import { extractSqlPlaceholders } from '@/features/development/lib/variables';

describe('SQL variables', () => {
  it('extracts unique valid placeholders', () => {
    expect(extractSqlPlaceholders('SELECT ${table}, ${table}, ${env-name}, ${1bad}')).toEqual(['table', 'env-name']);
  });
});
