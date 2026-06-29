'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpen,
  Boxes,
  Database,
  Gauge,
  Network,
  PlayCircle,
  Waypoints,
} from 'lucide-react';
import { useGetHealth } from '@/lib/sdk';
import { cn } from '@/lib/utils';

type ViewKey = 'overview' | 'jobs' | 'fluss' | 'paimon';

const navItems: Array<{ 
  key: ViewKey; 
  label: string; 
  path: string; 
  icon: React.ComponentType<{ className?: string }> 
}> = [
  { key: 'overview', label: '总览', path: '/', icon: Gauge },
  { key: 'jobs', label: 'Flink 作业', path: '/jobs', icon: PlayCircle },
  { key: 'fluss', label: 'Fluss 主题', path: '/fluss', icon: Network },
  { key: 'paimon', label: 'Paimon 目录', path: '/paimon', icon: Database },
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
    <aside className="fixed inset-y-0 left-0 z-20 hidden w-72 bg-white/85 backdrop-blur-lg border-r border-slate-200/60 px-4 py-6 shadow-[2px_0_12px_-4px_rgba(15,23,42,0.02),8px_0_24px_-4px_rgba(15,23,42,0.01)] overflow-hidden lg:block">
      {/* 动态流动数据网格与光晕 */}
      <div className="absolute inset-0 data-stream-bg opacity-[0.8] pointer-events-none" />
      <div className="absolute top-[-100px] right-[-100px] w-[250px] h-[250px] rounded-full bg-primary/6 blur-[80px] pointer-events-none" />
      <div className="absolute bottom-[-100px] left-[-100px] w-[200px] h-[200px] rounded-full bg-blue-500/4 blur-[60px] pointer-events-none" />

      <div className="relative z-10 mb-8 flex items-center gap-3 px-2.5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-primary to-blue-600 text-white shadow-lg shadow-primary/15">
          <Waypoints className="h-5 w-5" />
        </div>
        <div>
          <div className="text-base font-bold tracking-tight text-slate-900">RayFlow</div>
          <div className="text-[10px] font-bold tracking-wider text-slate-500">湖仓湖流一体</div>
        </div>
      </div>

      <nav className="relative z-10 space-y-1.5">
        {navItems.map((item) => {
          const Icon = item.icon;
          const selected = isSelected(item.path);
          return (
            <Link
              key={item.key}
              href={item.path}
              className={cn(
                'group flex h-10 w-full items-center gap-3 rounded-lg px-3.5 text-left text-sm font-semibold transition duration-200 border',
                selected
                  ? 'bg-primary/8 text-primary border-primary/15 shadow-sm shadow-primary/5 font-bold'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border-transparent',
              )}
            >
              <Icon className={cn('h-4.5 w-4.5 transition duration-200', selected ? 'text-primary' : 'text-slate-400 group-hover:text-slate-600')} />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="absolute bottom-6 left-4 right-4 space-y-4 z-10">
        <div className="space-y-1">
          <a
            className="flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-semibold text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
            href="/doc.html"
            target="_blank"
          >
            <BookOpen className="h-4 w-4 text-slate-400" />
            API 接口文档
          </a>
        </div>
        <div className="border-t border-slate-200/65 pt-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[9px] font-extrabold uppercase tracking-[0.2em] text-slate-400">
              RayFlow Console
            </span>
            <div className="flex items-center gap-1.5">
              <span className="rounded-md border border-emerald-200/60 bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-600">
                DEV
              </span>
              <span className="rounded-md border border-primary/15 bg-primary/5 px-1.5 py-0.5 text-[9px] font-bold text-primary">
                v{appVersion}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-center text-[10px] font-semibold text-slate-400">
            <span>© 2026 RayFlow Team</span>
          </div>
        </div>
      </div>
    </aside>
  );
}
