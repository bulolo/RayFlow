'use client';

import { PanelRightClose } from 'lucide-react';
import type { FlinkClusterResponse, FlinkJobResponse, FlinkJobRequest } from '@/shared/api/generated';
import { Button, Tooltip } from '@/components/ui';
import {
  JobInfoPanel,
  SavepointsPanel,
  SettingsPanel,
  VersionsPanel,
} from '@/features/development/components/job-editor-panels';
import { RightPanelTabs, type RightPanelTab } from '@/features/development/components/panel-rails';

interface DevelopmentSettingsSidebarProps {
  clusterAddress?: string;
  clusterList: FlinkClusterResponse[];
  draft: FlinkJobRequest;
  groupOptions: string[];
  isRunning: boolean;
  onChangeDraft: (value: FlinkJobRequest) => void;
  onTriggerSavepoint: () => void;
  onToggle: () => void;
  rightPanelTab: RightPanelTab;
  selectedJob: FlinkJobResponse | null;
  setRightPanelTab: (tab: RightPanelTab) => void;
  settingsCollapsed: boolean;
  settingsWidth: number;
}

function rightPanelTitle(tab: RightPanelTab) {
  if (tab === 'config') return '作业配置';
  if (tab === 'versions') return '历史版本';
  if (tab === 'savepoints') return '保存点';
  return '作业信息';
}

export function DevelopmentSettingsSidebar({
  clusterAddress,
  clusterList,
  draft,
  groupOptions,
  isRunning,
  onChangeDraft,
  onToggle,
  onTriggerSavepoint,
  rightPanelTab,
  selectedJob,
  setRightPanelTab,
  settingsCollapsed,
  settingsWidth,
}: DevelopmentSettingsSidebarProps) {
  return (
    <aside
      className="flex min-h-0 border-l border-slate-200 bg-zinc-50/50"
      style={{ width: settingsCollapsed ? 56 : settingsWidth }}
    >
      {!settingsCollapsed ? (
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50/50 px-3 backdrop-blur-sm">
            <div className="text-xs font-semibold text-slate-500">{rightPanelTitle(rightPanelTab)}</div>
            <Tooltip content="收起配置面板" side="left">
              <Button
                onClick={onToggle}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white p-0 text-slate-650 shadow-sm transition-all hover:bg-slate-50 active:scale-95"
                aria-label="收起配置面板"
              >
                <PanelRightClose className="h-3.5 w-3.5" />
              </Button>
            </Tooltip>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {rightPanelTab === 'config' ? (
              <SettingsPanel draft={draft} clusterList={clusterList} groupOptions={groupOptions} onChange={onChangeDraft} />
            ) : null}
            {rightPanelTab === 'versions' ? <VersionsPanel job={selectedJob} draft={draft} /> : null}
            {rightPanelTab === 'savepoints' ? (
              <SavepointsPanel
                isRunning={isRunning}
                job={selectedJob}
                onTrigger={onTriggerSavepoint}
                clusterAddress={clusterAddress}
              />
            ) : null}
            {rightPanelTab === 'info' ? <JobInfoPanel job={selectedJob} clusterAddress={clusterAddress} /> : null}
          </div>
        </div>
      ) : null}
      <RightPanelTabs
        activeTab={rightPanelTab}
        collapsed={settingsCollapsed}
        onChange={(tab) => {
          setRightPanelTab(tab);
          if (settingsCollapsed) onToggle();
        }}
        onToggle={onToggle}
      />
    </aside>
  );
}
