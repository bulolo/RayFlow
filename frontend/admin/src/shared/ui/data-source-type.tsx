import Image from 'next/image';
import type { DataSourceConnectionRequest } from '@/shared/api';

export type DataSourceEngine = DataSourceConnectionRequest['engine'];

export const dataSourceTypes = [
  { label: 'MySQL', value: 'MYSQL', port: 3306, logo: 'mysql' },
  { label: 'SQL Server', value: 'SQLSERVER', port: 1433, logo: 'sql-server' },
  { label: 'PostgreSQL', value: 'POSTGRESQL', port: 5432, logo: 'postgresql' },
  { label: 'MongoDB', value: 'MONGODB', port: 27017, logo: 'mongodb' },
  { label: 'StarRocks', value: 'STARROCKS', port: 9030, logo: 'starrocks' },
  { label: 'Doris', value: 'DORIS', port: 9030, logo: 'doris' },
] as const satisfies ReadonlyArray<{ label: string; value: DataSourceEngine; port: number; logo: string }>;

export function dataSourceTypeLabel(engine?: DataSourceEngine) {
  return dataSourceTypes.find((option) => option.value === engine)?.label ?? '—';
}

export function DataSourceIcon({ engine }: { engine?: DataSourceEngine }) {
  const logo = dataSourceTypes.find((type) => type.value === engine)?.logo;
  return logo ? <Image src={`/logos/databases/${logo}.svg`} alt="" width={22} height={22} className="shrink-0 object-contain" unoptimized /> : null;
}
