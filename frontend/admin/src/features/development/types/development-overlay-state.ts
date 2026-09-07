import type { ExtendedJob } from '@/types/extended';

export interface DevelopmentJobContextMenuState {
  job: ExtendedJob;
  x: number;
  y: number;
}

export interface DevelopmentGroupContextMenuState {
  group: string;
  rows: ExtendedJob[];
  x: number;
  y: number;
}

export interface DevelopmentConfirmDialogState {
  description: string;
  onConfirm: () => Promise<void>;
  submitLabel: string;
  title: string;
}
