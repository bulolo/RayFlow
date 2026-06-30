'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpen,
  Gauge,
  PlayCircle,
  Waypoints,
} from 'lucide-react';
import { useGetHealth } from '@/lib/sdk';
import { cn } from '@/lib/utils';

type ViewKey = 'overview' | 'jobs';

const navGroups: Array<{
  group: string;
  items: Array<{
    key: ViewKey;
    label: string;
    path: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}> = [
    {
      group: '控制台',
      items: [{ key: 'overview', label: '总览', path: '/', icon: Gauge }],
    },
    {
      group: '运行管理',
      items: [{ key: 'jobs', label: 'Flink 作业', path: '/jobs', icon: PlayCircle }],
    },
  ];

export function Sidebar() {
  const pathname = usePathname();
  const health = useGetHealth();
  const appVersion = health.data?.version ?? '0.1.0';

  const isSelected = (itemPath: string) => {
    if (itemPath === '/') {
      return pathname === '/';
    }
    return pathname.startsWith(itemPath);
  };

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-56 border-r border-border-subtle bg-white lg:flex lg:flex-col">
      <div className="flex h-16 items-center px-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-white shadow-sm">
          <Waypoints className="h-5 w-5" />
        </div>
        <div className="ml-3 min-w-0">
          <div className="text-base font-bold tracking-tight text-slate-900">RayFlow</div>
          <div className="label-xs mt-1">湖仓湖流一体</div>
        </div>
      </div>

      <nav className="custom-scrollbar flex-1 space-y-6 overflow-y-auto px-4 py-4">
        {navGroups.map((group) => (
          <div key={group.group} className="space-y-1.5">
            <div className="label-xs px-3">{group.group}</div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const selected = isSelected(item.path);
              return (
                <Link
                  key={item.key}
                  href={item.path}
                  className={cn(
                    'group flex h-10 w-full items-center gap-3 rounded-md px-3 text-left text-sm font-medium transition-colors',
                    selected
                      ? 'bg-primary/10 text-primary font-bold'
                      : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900',
                  )}
                >
                  <Icon className={cn('h-4 w-4 shrink-0 transition-colors', selected ? 'text-primary' : 'text-slate-400 group-hover:text-slate-600')} />
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="mt-auto border-t border-border-subtle px-4 py-4">
        <div className="space-y-1.5">
          <a
            className="flex items-center gap-3 rounded-md px-3 py-2 text-xs font-medium text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
            href="/doc.html"
            target="_blank"
          >
            <BookOpen className="h-4 w-4 text-slate-400" />
            API 接口文档
          </a>
        </div>
        <div className="mt-5 border-t border-border-subtle pt-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="label-xs">
              RayFlow
            </span>
            <div className="flex items-center gap-1.5">
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                DEV
              </span>
              <span className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                v{appVersion}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-center text-[10px] font-medium text-slate-400">
            <span>© 2026 RayFlow Team</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
