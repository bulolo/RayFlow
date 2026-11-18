'use client';

import { useEffect, useState } from 'react';
import type {
  OpsK8sStatusFilter,
  OpsModeFilter,
  OpsStatusFilter,
  OpsTypeFilter,
} from '@/features/development/lib/ops-filters';

export type OpsSortField = 'jobName' | 'updatedAt';
export type OpsSortOrder = 'asc' | 'desc';

export function useDevelopmentOpsState() {
  const [opsStatusFilter, setOpsStatusFilter] = useState<OpsStatusFilter>('all');
  const [opsK8sStatusFilter, setOpsK8sStatusFilter] = useState<OpsK8sStatusFilter>('all');
  const [opsSelectionMode, setOpsSelectionMode] = useState(false);
  const [opsJobNameKeyword, setOpsJobNameKeyword] = useState('');
  const [debouncedOpsJobNameKeyword, setDebouncedOpsJobNameKeyword] = useState('');
  const [opsTagKeyword, setOpsTagKeyword] = useState('');
  const [debouncedOpsTagKeyword, setDebouncedOpsTagKeyword] = useState('');
  const [opsTypeFilter, setOpsTypeFilter] = useState<OpsTypeFilter>('all');
  const [opsModeFilter, setOpsModeFilter] = useState<OpsModeFilter>('all');
  const [opsTargetFilter, setOpsTargetFilter] = useState('all');
  const [opsPage, setOpsPage] = useState(1);
  const [opsPageSize, setOpsPageSize] = useState(10);
  const [opsSortField, setOpsSortField] = useState<OpsSortField>('jobName');
  const [opsSortOrder, setOpsSortOrder] = useState<OpsSortOrder>('asc');
  const [selectedOpsJobIds, setSelectedOpsJobIds] = useState<number[]>([]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedOpsJobNameKeyword(opsJobNameKeyword);
      setOpsPage((current) => (current === 1 ? current : 1));
      setSelectedOpsJobIds((current) => (current.length ? [] : current));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [opsJobNameKeyword]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedOpsTagKeyword(opsTagKeyword);
      setOpsPage((current) => (current === 1 ? current : 1));
      setSelectedOpsJobIds((current) => (current.length ? [] : current));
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

  function handleOpsK8sStatusFilterChange(filter: string) {
    setOpsK8sStatusFilter(filter as OpsK8sStatusFilter);
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  function handleOpsTypeFilterChange(filter: string) {
    setOpsTypeFilter(filter as OpsTypeFilter);
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  function handleOpsModeFilterChange(filter: string) {
    setOpsModeFilter(filter as OpsModeFilter);
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  function handleOpsTargetFilterChange(filter: string) {
    setOpsTargetFilter(filter);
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
      setOpsSortOrder(field === 'jobName' ? 'asc' : 'desc');
    }
    setOpsPage(1);
    setSelectedOpsJobIds([]);
  }

  return {
    debouncedOpsJobNameKeyword,
    debouncedOpsTagKeyword,
    handleOpsFilterChange,
    handleOpsK8sStatusFilterChange,
    handleOpsJobNameSearchChange,
    handleOpsTagSearchChange,
    handleOpsSelectionModeChange,
    handleOpsSortChange,
    handleOpsTypeFilterChange,
    handleOpsModeFilterChange,
    handleOpsTargetFilterChange,
    opsJobNameKeyword,
    opsK8sStatusFilter,
    opsPage,
    opsPageSize,
    opsSelectionMode,
    opsSortField,
    opsSortOrder,
    opsStatusFilter,
    opsTagKeyword,
    opsTypeFilter,
    opsModeFilter,
    opsTargetFilter,
    selectedOpsJobIds,
    setOpsPage,
    setOpsPageSize,
    setOpsSelectionMode,
    setSelectedOpsJobIds,
  };
}
