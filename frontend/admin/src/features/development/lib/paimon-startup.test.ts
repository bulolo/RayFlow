import { describe, expect, it } from 'vitest';
import { extractPaimonSourceTables } from './paimon-startup';

describe('extractPaimonSourceTables', () => {
  it('recognizes two-part source tables under the paimon-catalog variable', () => {
    const sql = `
      SET 'execution.runtime-mode' = 'STREAMING';
      \${paimon-catalog}
      CREATE TABLE IF NOT EXISTS dim_bpm_organization (id INT) WITH ('connector' = 'paimon');
      INSERT INTO dim_bpm_organization
      SELECT o.id
      FROM \`user\`.ods_organization o
      LEFT JOIN \`default\`.dwd_bpm_dict_data AS ct ON ct.dict_type = 'currency_type';
    `;

    expect(extractPaimonSourceTables(sql)).toEqual([
      'paimon.default.dwd_bpm_dict_data',
      'paimon.user.ods_organization',
    ]);
  });

  it('uses the catalog name from the built-in Paimon catalog variable', () => {
    const sql = `
      \${rayflow-paimon-catalog}
      INSERT INTO sink_table
      SELECT id FROM \`default\`.source_table;
    `;

    expect(extractPaimonSourceTables(sql)).toEqual(['rayflow-paimon.default.source_table']);
  });
});
