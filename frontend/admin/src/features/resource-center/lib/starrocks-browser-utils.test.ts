import { describe, expect, it } from 'vitest';
import { extractStarRocksObjectComment, formatStarRocksColumnExtra, parseStarRocksPartitions, quoteSqlIdentifier } from '@/features/resource-center/lib/starrocks-browser-utils';

describe('StarRocks SQL helpers', () => {
  it('quotes embedded identifier delimiters', () => {
    expect(quoteSqlIdentifier('sales`daily')).toBe('`sales``daily`');
  });

  it('extracts the object comment before table options', () => {
    expect(extractStarRocksObjectComment("CREATE TABLE t (id BIGINT) COMMENT 'daily sales' DISTRIBUTED BY HASH(id)"))
      .toBe('daily sales');
  });

  it('hides empty StarRocks column extension markers', () => {
    expect(formatStarRocksColumnExtra('NONE')).toBe('-');
    expect(formatStarRocksColumnExtra('')).toBe('-');
    expect(formatStarRocksColumnExtra(' null ')).toBe('-');
    expect(formatStarRocksColumnExtra('BLOOM_FILTER')).toBe('BLOOM_FILTER');
  });

  it('derives partition dates from common partition names', () => {
    expect(parseStarRocksPartitions([{ PartitionName: 'p20260710' }])[0]).toMatchObject({
      end: '2026-07-11',
      source: 'name',
      start: '2026-07-10',
    });
  });
});
