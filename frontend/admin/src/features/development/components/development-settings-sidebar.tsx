'use client';

import dynamic from 'next/dynamic';
import type { FlinkRuntimeResponse, JobResponse, JobRequest } from '@/shared/api';
import { AlertSettingsPanel } from '@/features/development/components/alert-settings-panel';
import { CommandPreviewPanel } from '@/features/development/components/command-preview-panel';
import { JobInfoPanel } from '@/features/development/components/job-info-panel';
import { JobReferencesPanel } from '@/features/development/components/job-references-panel';
import { SettingsPanel } from '@/features/development/components/job-side-panels/settings-panel';
import { RightPanelTabs, type RightPanelTab } from '@/features/development/components/panel-rails';
import type { PublishAttentionTone } from '@/features/development/lib/publish-status';

function SidePanelLoading() {
  return <div className="h-48 animate-pulse rounded-lg bg-slate-100" aria-label="作业面板加载中" />;
}

const HistoryPanel = dynamic(
  () => import('@/features/development/components/job-side-panels/history-panel').then((module) => module.HistoryPanel),
  { loading: SidePanelLoading },
);
const SavepointsPanel = dynamic(
  () => import('@/features/development/components/job-side-panels/savepoints-panel').then((module) => module.SavepointsPanel),
  { loading: SidePanelLoading },
);
const VersionsPanel = dynamic(
  () => import('@/features/development/components/job-side-panels/versions-panel').then((module) => module.VersionsPanel),
  { loading: SidePanelLoading },
);

interface DevelopmentSettingsSidebarProps {
  clusterAddress?: string;
  clusterList: FlinkRuntimeResponse[];
  draft: JobRequest;
  groupOptions: string[];
  hasUnsavedChanges: boolean;
  isRunning: boolean;
  onChangeDraft: (value: JobRequest) => void;
  onPublish: (remark?: string) => void | Promise<void>;
  onTriggerSavepoint: () => void;
  onToggle: () => void;
  onVersionsChanged?: () => void | Promise<void>;
  rightPanelTab: RightPanelTab;
  selectedJob: JobResponse | null;
  setRightPanelTab: (tab: RightPanelTab) => void;
  settingsCollapsed: boolean;
  settingsWidth: number;
  publishPending: boolean;
  publishStatusDot?: PublishAttentionTone;
  publishTooltip: string;
}

function rightPanelTitle(tab: RightPanelTab) {
  if (tab === 'config') return '作业配置';
  if (tab === 'alerts') return '告警配置';
  if (tab === 'command') return '提交命令';
  if (tab === 'versions') return '历史版本';
  if (tab === 'savepoints') return '状态快照';
  if (tab === 'history') return '执行记录';
  if (tab === 'references') return '作业引用';
  return '作业信息';
}

export function DevelopmentSettingsSidebar({
  clusterAddress,
  clusterList,
  draft,
  groupOptions,
  hasUnsavedChanges,
  isRunning,
  onChangeDraft,
  onPublish,
  onToggle,
  onTriggerSavepoint,
  onVersionsChanged,
  rightPanelTab,
  selectedJob,
  setRightPanelTab,
  settingsCollapsed,
  settingsWidth,
  publishPending,
  publishStatusDot,
  publishTooltip,
}: DevelopmentSettingsSidebarProps) {
  const nonFlinkJob = draft.jobType === 'SHELL' || draft.jobType === 'STARROCKS_SQL';
  const udfJob = draft.jobType === 'FLINK_UDF';
  const allowedTabs: RightPanelTab[] = udfJob
    ? ['config', 'versions', 'history', 'info', 'references']
    : nonFlinkJob
    ? ['config', 'alerts', 'versions', 'history', 'info', 'references']
    : ['config', 'alerts', 'command', 'versions', 'savepoints', 'history', 'info', 'references'];
  const visibleTab = allowedTabs.includes(rightPanelTab) ? rightPanelTab : 'config';
  return (
    <aside
      className="flex min-h-0 border-l border-slate-200 bg-zinc-50/50"
      style={{ width: settingsCollapsed ? 56 : settingsWidth }}
    >
      {!settingsCollapsed ? (
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-12 shrink-0 items-center border-b border-slate-200 bg-slate-50/50 px-3 backdrop-blur-sm">
            <div className="text-xs font-semibold text-slate-500">{rightPanelTitle(visibleTab)}</div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {visibleTab === 'config' ? (
              <SettingsPanel draft={draft} clusterList={clusterList} groupOptions={groupOptions} onChange={onChangeDraft} />
            ) : null}
            {visibleTab === 'alerts' ? <AlertSettingsPanel draft={draft} onChange={onChangeDraft} /> : null}
            {visibleTab === 'command' ? <CommandPreviewPanel draft={draft} /> : null}
            {visibleTab === 'versions' ? (
              <VersionsPanel
                job={selectedJob}
                draft={draft}
                hasUnsavedChanges={hasUnsavedChanges}
                onPublish={onPublish}
                onRestoreDraft={onChangeDraft}
                onVersionsChanged={onVersionsChanged}
                publishPending={publishPending}
                publishStatusDot={publishStatusDot}
                publishTooltip={publishTooltip}
              />
            ) : null}
            {visibleTab === 'savepoints' ? (
              <SavepointsPanel
                isRunning={isRunning}
                job={selectedJob}
                onTrigger={onTriggerSavepoint}
                onStarted={onVersionsChanged}
                clusterAddress={clusterAddress}
              />
            ) : null}
            {visibleTab === 'history' ? <HistoryPanel job={selectedJob} /> : null}
            {visibleTab === 'info' ? <JobInfoPanel job={selectedJob} clusterAddress={clusterAddress} runtimeName={clusterList.find((cluster) => cluster.id === selectedJob?.clusterId)?.clusterName} /> : null}
            {visibleTab === 'references' ? <JobReferencesPanel job={selectedJob} /> : null}
          </div>
        </div>
      ) : null}
      <RightPanelTabs
        activeTab={visibleTab}
        allowedTabs={allowedTabs}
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
