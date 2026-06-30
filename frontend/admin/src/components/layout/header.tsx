'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  ChevronRight,
  LogOut,
  Network,
  Settings,
  UserRound,
  Waypoints,
} from 'lucide-react';
import { useGetCurrentUser, useLogout } from '@/lib/sdk';
import { useUIStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui';

export function Header() {
  const router = useRouter();
  const [orgOpen, setOrgOpen] = useState(false);

  const {
    selectedOrg,
    setSelectedOrg,
    setSettingsOpen,
    sessionHydrated,
    hydrateSession,
    user,
    token,
    clearSession,
  } = useUIStore();

  const currentUser = useGetCurrentUser({ query: { enabled: Boolean(token), retry: false } });
  const logout = useLogout();

  useEffect(() => {
    hydrateSession();
  }, [hydrateSession]);

  useEffect(() => {
    if (currentUser.data && token) {
      useUIStore.getState().setSession(token, currentUser.data);
    }
  }, [currentUser.data, token]);

  return (
    <header className="sticky top-0 z-10 border-b border-slate-200/50 bg-white/80 backdrop-blur-md">
      <div className="flex h-16 items-center justify-between gap-4 px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-4">
          <div className="lg:hidden flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-tr from-primary to-blue-600 text-white shadow-sm">
            <Waypoints className="h-4 w-4" />
          </div>
          <div className="lg:hidden">
            <div className="text-base font-bold text-slate-900">RayFlow</div>
          </div>
          
          {/* 租户（组织）切换器 */}
          <div className="relative hidden lg:block">
            <button
              onClick={() => setOrgOpen(!orgOpen)}
              className="flex items-center gap-2 rounded-lg border border-slate-200/60 bg-white px-3 py-1.5 shadow-[0_1px_2px_rgba(15,23,42,0.02)] hover:border-slate-300 transition duration-150 text-xs font-bold text-slate-700 active:scale-[0.98]"
            >
              <div className="flex h-5 w-5 items-center justify-center rounded bg-primary/5 text-primary">
                <Network className="h-3.5 w-3.5" />
              </div>
              <span>{selectedOrg}</span>
              <ChevronRight className="h-3 w-3 rotate-90 text-slate-400" />
            </button>

            {orgOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setOrgOpen(false)} />
                <div className="absolute left-0 mt-2 w-44 rounded-lg border border-slate-200/60 bg-white/95 backdrop-blur-md p-1.5 shadow-[0_4px_20px_-2px_rgba(15,23,42,0.06),0_10px_30px_-4px_rgba(15,23,42,0.03)] z-40 animate-in fade-in-50 slide-in-from-top-1 duration-100">
                  {['默认组织', '大数据中心', '金融运维部'].map((org) => (
                    <button
                      key={org}
                      onClick={() => {
                        setSelectedOrg(org);
                        setOrgOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-bold transition duration-150",
                        selectedOrg === org
                          ? "bg-primary/5 text-primary"
                          : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      )}
                    >
                      {org}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Button
            aria-label="系统设置"
            onClick={() => setSettingsOpen(true)}
            title="系统设置"
            className="h-9 w-9 p-0 rounded-lg border border-slate-200/60 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.02)] hover:border-slate-300 hover:bg-slate-50 text-slate-600"
          >
            <Settings className="h-4 w-4" />
          </Button>
          {!sessionHydrated ? (
            <div className="h-9 w-[86px] rounded-lg border border-slate-200/60 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.02)]" />
          ) : user ? (
            <div className="flex items-center gap-2 rounded-lg border border-slate-200/60 bg-white px-2.5 py-1 shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
              <div className="flex h-7 w-7 items-center justify-center rounded bg-primary/5 text-primary font-semibold text-sm">
                <UserRound className="h-4 w-4" />
              </div>
              <div className="hidden leading-tight md:block">
                <div className="text-xs font-bold text-slate-800">{user.nickname}</div>
                <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{user.role}</div>
              </div>
              <button
                className="rounded p-1 text-slate-400 transition hover:bg-slate-50 hover:text-slate-600 ml-1"
                onClick={() => {
                  logout.mutate(undefined, {
                    onSettled: () => {
                      clearSession();
                      router.push('/login');
                    },
                  });
                }}
                title="退出登录"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Button asChild variant="primary" className="h-9 rounded-lg">
              <Link href="/login">
                <UserRound className="h-4 w-4" />
                登录
              </Link>
            </Button>
          )}
        </div>
      </div>
    </header>
  );
}
