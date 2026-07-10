'use client';

import { useEffect, useState } from 'react';

export type OpsStatusFilter = 'all' | 'running' | 'abnormal' | 'created' | 'canceled' | 'finished';
export type OpsTypeFilter = 'all' | 'SQL' | 'JAR' | 'PYTHON';
export type OpsRuntimeModeFilter = 'all' | 'STREAMING' | 'BATCH';
export type OpsSortField = 'job_name' | 'updated_at';
export type OpsSortOrder = 'asc' | 'desc';

export function useDevelopmentOpsState() {
  const [opsStatusFilter, setOpsStatusFilter] = useState<OpsStatusFilter>('all');
  const [opsSelectionMode, setOpsSelectionMode] = useState(false);
  const [opsJobNameKeyword, setOpsJobNameKeyword] = useState('');
  const [debouncedOpsJobNameKeyword, setDebouncedOpsJobNameKeyword] = useState('');
  const [opsTagKeyword, setOpsTagKeyword] = useState('');
  const [debouncedOpsTagKeyword, setDebouncedOpsTagKeyword] = useState('');
  const [opsTypeFilter, setOpsTypeFilter] = useState<OpsTypeFilter>('all');
  const [opsRuntimeModeFilter, setOpsRuntimeModeFilter] = useState<OpsRuntimeModeFilter>('all');
  const [opsPage, setOpsPage] = useState(1);
  const [opsPageSize, setOpsPageSize] = useState(10);
  const [opsSortField, setOpsSortField] = useState<OpsSortField>('updated_at');
  const [opsSortOrder, setOpsSortOrder] = useState<OpsSortOrder>('desc');
  const [selectedOpsJobIds, setSelectedOpsJobIds] = useState<number[]>([]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedOpsJobNameKeyword(opsJobNameKeyword);
      setOpsPage(1);
      setSelectedOpsJobIds([]);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [opsJobNameKeyword]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedOpsTagKeyword(opsTagKeyword);
      setOpsPage(1);
      setSelectedOpsJobIds([]);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [opsTagKeyword]);

  function handleOpsSelectionModeChange(enabled: boolean) {
    setOpsSelectionMode(enabled);
    setSelectedOpsJobIds([]);
  }

  function handleOpsFilterChange(filter: string) {
    setOpsStatusFilter(filter as OpsStatusFilter);
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  function handleOpsTypeFilterChange(filter: string) {
    setOpsTypeFilter(filter as OpsTypeFilter);
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  function handleOpsRuntimeModeFilterChange(filter: string) {
    setOpsRuntimeModeFilter(filter as OpsRuntimeModeFilter);
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  function handleOpsJobNameSearchChange(value: string) {
    setOpsJobNameKeyword(value);
  }

  function handleOpsTagSearchChange(value: string) {
    setOpsTagKeyword(value);
  }

  function handleOpsSortChange(field: OpsSortField) {
    if (field === opsSortField) {
      setOpsSortOrder((current) => current === 'asc' ? 'desc' : 'asc');
    } else {
      setOpsSortField(field);
      setOpsSortOrder(field === 'job_name' ? 'asc' : 'desc');
    }
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  return {
    debouncedOpsJobNameKeyword,
    debouncedOpsTagKeyword,
    handleOpsFilterChange,
    handleOpsJobNameSearchChange,
    handleOpsRuntimeModeFilterChange,
    handleOpsTagSearchChange,
    handleOpsSelectionModeChange,
    handleOpsSortChange,
    handleOpsTypeFilterChange,
    opsJobNameKeyword,
    opsPage,
    opsPageSize,
    opsRuntimeModeFilter,
    opsSelectionMode,
    opsSortField,
    opsSortOrder,
    opsStatusFilter,
    opsTagKeyword,
    opsTypeFilter,
    selectedOpsJobIds,
    setOpsPage,
    setOpsPageSize,
    setOpsSelectionMode,
    setSelectedOpsJobIds,
  };
}
