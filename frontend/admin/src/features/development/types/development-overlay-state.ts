import type { JobResponse } from '@/shared/api';

export interface DevelopmentJobContextMenuState {
  job: JobResponse;
  x: number;
  y: number;
}

export interface DevelopmentGroupContextMenuState {
  group: string;
  rows: JobResponse[];
  x: number;
  y: number;
}

export interface DevelopmentConfirmDialogState {
  description: string;
  onConfirm: () => Promise<void>;
  submitLabel: string;
  title: string;
}
