'use client';

import { useState } from 'react';
import { SelectField } from '@/components/ui';
import { DataSourceIcon, dataSourceTypes } from '@/shared/ui/data-source-type';
import type { JobRequest } from '@/shared/api';
import { useWorkspaceDataSources } from '@/shared/api/use-workspace-connections';

const databaseTypeOptions = dataSourceTypes
  .filter(({ value }) => value !== 'MONGODB')
  .map(({ label, value }) => ({ label, value, icon: <DataSourceIcon engine={value} /> }));

export function DatabaseSqlConnectionField({ job, onChange }: {
  job: JobRequest;
  onChange: (job: JobRequest) => void;
}) {
  const sources = useWorkspaceDataSources();
  const [chosenType, setChosenType] = useState('');
  const boundSource = job.dataSourceConnectionId
    ? sources.data?.find((source) => source.engine !== 'STARROCKS' && source.id === job.dataSourceConnectionId)
    : sources.data?.find((source) => source.engine === 'STARROCKS' && source.id === job.starrocksConnectionId);
  const databaseType = job.starrocksConnectionId ? 'STARROCKS' : boundSource?.engine ?? chosenType;
  const selectedId = job.dataSourceConnectionId ?? job.starrocksConnectionId;
  const selected = selectedId == null ? '' : String(selectedId);
  const options = (sources.data ?? [])
    .filter((source) => source.engine === databaseType && source.id != null && source.status !== 'INACTIVE')
    .map((source) => ({ label: source.connectionName ?? `连接 #${source.id}`, value: String(source.id) }));
  if (selected && !options.some((option) => option.value === selected)) {
    options.unshift({ label: boundSource?.connectionName ?? `当前连接 #${selectedId}`, value: selected });
  }

  function changeConnection(id?: number, useStarRocks = databaseType === 'STARROCKS') {
    onChange({
      ...job,
      dataSourceConnectionId: useStarRocks ? undefined : id,
      starrocksConnectionId: useStarRocks ? id : undefined,
      starrocksStatementType: useStarRocks ? job.starrocksStatementType ?? 'QUERY' : 'QUERY',
    });
  }

  return (
    <>
      <SelectField
        label="数据库类型"
        value={databaseType}
        placeholder="选择数据库类型"
        options={databaseTypeOptions}
        onValueChange={(value) => {
          if (value === databaseType) return;
          setChosenType(value);
          changeConnection(undefined, value === 'STARROCKS');
        }}
        required
      />
      <SelectField
        label="数据源"
        value={selected}
        placeholder={databaseType ? '选择数据源' : '请先选择数据库类型'}
        options={options}
        onValueChange={(value) => changeConnection(Number(value))}
        required
        disabled={!databaseType || sources.isPending || !options.length}
        error={sources.isError ? '无法读取数据源' : undefined}
        hint={!sources.canRead ? '需要数据源或 StarRocks 的查看权限。'
          : databaseType && !sources.isPending && !options.length
          ? '请在「资源中心 → 数据源」添加或启用此类型的连接。'
          : job.dataSourceConnectionId ? '使用此数据源执行只读查询。' : undefined}
      />
    </>
  );
}
