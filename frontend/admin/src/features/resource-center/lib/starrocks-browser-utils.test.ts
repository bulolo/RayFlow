import { describe, expect, it } from 'vitest';
import {
  buildStarRocksMaterializedViewCancelSql,
  buildStarRocksMaterializedViewDropSql,
  buildStarRocksMaterializedViewPartitionRefreshSql,
  buildStarRocksMaterializedViewRefreshSql,
  buildStarRocksExternalTableRefreshSql,
  extractStarRocksObjectComment,
  formatStarRocksBrowserError,
  formatStarRocksColumnExtra,
  matchesStarRocksTreeKeyword,
  parseStarRocksPartitions,
  quoteSqlIdentifier,
} from '@/features/resource-center/lib/starrocks-browser-utils';

describe('StarRocks SQL helpers', () => {
  it('quotes embedded identifier delimiters', () => {
    expect(quoteSqlIdentifier('sales`daily')).toBe('`sales``daily`');
  });

  it('matches StarRocks directory keywords across names and types', () => {
    expect(matchesStarRocksTreeKeyword('  SALES ', 'default_catalog', 'sales_daily')).toBe(true);
    expect(matchesStarRocksTreeKeyword('物化视图', 'orders_mv', '物化视图')).toBe(true);
    expect(matchesStarRocksTreeKeyword('customer', 'orders', '表')).toBe(false);
    expect(matchesStarRocksTreeKeyword('', 'orders')).toBe(true);
  });

  it('builds materialized view commands with fully qualified names', () => {
    expect(buildStarRocksMaterializedViewRefreshSql('default_catalog', 'analytics', 'daily_sales'))
      .toBe('REFRESH MATERIALIZED VIEW `default_catalog`.`analytics`.`daily_sales`;');
    expect(buildStarRocksMaterializedViewRefreshSql('default_catalog', 'analytics', 'daily_sales', true))
      .toBe('REFRESH MATERIALIZED VIEW `default_catalog`.`analytics`.`daily_sales` FORCE;');
    expect(buildStarRocksMaterializedViewCancelSql('default_catalog', 'analytics', 'daily_sales'))
      .toBe('CANCEL REFRESH MATERIALIZED VIEW `default_catalog`.`analytics`.`daily_sales`;');
    expect(buildStarRocksMaterializedViewDropSql('default_catalog', 'analytics', 'daily_sales'))
      .toBe('DROP MATERIALIZED VIEW `default_catalog`.`analytics`.`daily_sales`;');
  });

  it('builds external table metadata refresh commands', () => {
    expect(buildStarRocksExternalTableRefreshSql('paimon', 'default', 'dwm_wms_lot_change'))
      .toBe('REFRESH EXTERNAL TABLE `paimon`.`default`.`dwm_wms_lot_change`;');
  });

  it('escapes materialized view partition boundaries', () => {
    expect(buildStarRocksMaterializedViewPartitionRefreshSql('default_catalog', 'analytics', 'daily_sales', ' 2026-07-10 ', '2026-07-11"test'))
      .toBe('REFRESH MATERIALIZED VIEW `default_catalog`.`analytics`.`daily_sales` PARTITION START("2026-07-10") END("2026-07-11\\"test");');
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

  it('does not duplicate the StarRocks browser error prefix', () => {
    expect(formatStarRocksBrowserError('StarRocks 浏览失败：Cannot invoke Object.toString()'))
      .toBe('StarRocks 浏览失败：Cannot invoke Object.toString()');
    expect(formatStarRocksBrowserError(null))
      .toBe('StarRocks 浏览失败：请检查连接、账号权限和默认库');
  });

  it('derives partition dates from common partition names', () => {
    expect(parseStarRocksPartitions([{ PartitionName: 'p20260710' }])[0]).toMatchObject({
      end: '2026-07-11',
      source: 'name',
      start: '2026-07-10',
    });
  });

  it('reads partition ranges returned by external catalog metadata', () => {
    expect(parseStarRocksPartitions([{
      PARTITION_NAME: 'p20260901',
      PARTITION_VALUE: '[2026-09-01, 2026-09-02)',
    }])[0]).toMatchObject({
      end: '2026-09-02',
      range: '[2026-09-01, 2026-09-02)',
      source: 'range',
      start: '2026-09-01',
    });
  });
});
