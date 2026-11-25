export function lineageJobSourceLabel(sourceTypes: string[], jobId: number) {
  const source = sourceTypes.map((type) => {
    const normalized = type.trim().toUpperCase().replaceAll('-', '_').replaceAll(' ', '_');
    if (normalized === 'SQLSERVER' || normalized === 'SQL_SERVER') return 'SQL Server';
    if (normalized === 'VALUES') return '常量值';
    if (normalized === 'LITERAL') return '常量表达式';
    if (normalized === 'UNKNOWN') return '未识别来源';
    return type;
  }).join('、') || '未识别';
  return jobId < 0 ? `Debezium（${source}）` : source;
}
