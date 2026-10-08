'use client';

import { FlinkSettingsPanel } from './flink-settings-panel';
import { ShellSettingsPanel } from './shell-settings-panel';
import { StarRocksSqlSettingsPanel } from './starrocks-sql-settings-panel';
import type { SettingsPanelProps } from './settings-panel-shared';

export function SettingsPanel(props: SettingsPanelProps) {
  if (props.draft.jobType === 'SHELL') return <ShellSettingsPanel {...props} />;
  if (props.draft.jobType === 'STARROCKS_SQL') return <StarRocksSqlSettingsPanel {...props} />;
  return <FlinkSettingsPanel {...props} />;
}
