import {
  Braces,
  Camera,
  Clock3,
  FileCode2,
  Info,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Settings2,
} from 'lucide-react';

export type RightPanelTab = 'config' | 'versions' | 'savepoints' | 'info';
export type LeftPanelTab = 'jobs' | 'variables';

type LeftPanelTabsProps = {
  activeTab: LeftPanelTab;
  collapsed: boolean;
  onChange: (tab: LeftPanelTab) => void;
  onToggle: () => void;
};

type RightPanelTabsProps = {
  activeTab: RightPanelTab;
  collapsed: boolean;
  onChange: (tab: RightPanelTab) => void;
  onToggle: () => void;
};

export function LeftPanelTabs({
  activeTab,
  collapsed,
  onChange,
  onToggle,
}: LeftPanelTabsProps) {
  const tabs: Array<{ key: LeftPanelTab; label: string; icon: typeof FileCode2 }> = [
    { key: 'jobs', label: '作业', icon: FileCode2 },
    { key: 'variables', label: '变量', icon: Braces },
  ];

  return (
    <div className="flex w-14 shrink-0 flex-col items-center justify-between bg-white py-2">
      <div className="flex w-full flex-col items-center gap-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onChange(tab.key)}
              className={`flex h-11 w-11 items-center justify-center rounded-lg transition ${
                active ? 'bg-primary/8 text-primary' : 'text-muted-foreground hover:bg-zinc-100 hover:text-foreground'
              }`}
              title={tab.label}
            >
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onToggle}
        className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-zinc-100 hover:text-foreground"
        title={collapsed ? '展开左侧' : '收起左侧'}
      >
        {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
      </button>
    </div>
  );
}

export function RightPanelTabs({
  activeTab,
  collapsed,
  onChange,
  onToggle,
}: RightPanelTabsProps) {
  const tabs: Array<{ key: RightPanelTab; label: string; icon: typeof FileCode2 }> = [
    { key: 'config', label: '配置', icon: Settings2 },
    { key: 'versions', label: '版本', icon: Clock3 },
    { key: 'savepoints', label: '快照', icon: Camera },
    { key: 'info', label: '信息', icon: Info },
  ];

  return (
    <div className="flex w-14 shrink-0 flex-col items-center justify-between border-l border-border/80 bg-white py-2">
      <div className="flex w-full flex-col items-center gap-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onChange(tab.key)}
              className={`flex h-11 w-11 items-center justify-center rounded-lg transition ${
                active ? 'bg-primary/8 text-primary' : 'text-muted-foreground hover:bg-zinc-100 hover:text-foreground'
              }`}
              title={tab.label}
            >
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
      </div>
      <button
        type="button"
        onClick={onToggle}
        className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-zinc-100 hover:text-foreground"
        title={collapsed ? '展开右侧' : '收起右侧'}
      >
        {collapsed ? <PanelRightOpen className="h-4 w-4" /> : <PanelRightClose className="h-4 w-4" />}
      </button>
    </div>
  );
}
