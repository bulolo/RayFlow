'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Calendar,
  ChevronRight,
  DatabaseZap,
  Gauge,
  Github,
  LogOut,
  Menu,
  Network,
  PlayCircle,
  UserRound,
  X,
} from 'lucide-react';
import { useGetCurrentUser, useListMyTenants, useLogout } from '@/shared/api';
import { getPlatformRoleLabel, isPlatformSuperAdmin } from '@/shared/auth/roles';
import { useAuthStore } from '@/stores/auth-store';
import { useTenantStore } from '@/stores/tenant-store';
import { useUIStore } from '@/stores/ui-store';
import { APP_VERSION } from '@/lib/config/app';
import { cn } from '@/lib/utils';
import { switchTenant } from '@/shared/tenant/switch-tenant';
import { Button, Tooltip } from '@/components/ui';
import { PlatformBrandMark } from '@/features/platform/components/platform-brand-mark';
import { usePlatformBranding } from '@/features/platform/components/platform-branding-provider';

const navItems = [
  { label: '总览', path: '/', icon: Gauge },
  { label: '开发运维', path: '/development', icon: PlayCircle },
  { label: '任务调度', path: '/scheduler', icon: Calendar },
  { label: '资源中心', path: '/resource-center', icon: DatabaseZap },
  { label: '配置中心', path: '/config-center', icon: Building2 },
];

const GITHUB_REPOSITORY_URL = 'https://github.com/bulolo/RayFlow';

export function Header() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [orgOpen, setOrgOpen] = useState(false);
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const { loading: brandingLoading, logoUrl, platformName, platformTagline } = usePlatformBranding();

  const setPlatformOpen = useUIStore((state) => state.setPlatformOpen);
  const { selectedOrg, setSelectedTenant, setTenantOptions, tenantOptions, hydrateTenantSelection } = useTenantStore();
  const { authenticated, sessionHydrated, hydrateSession, user, clearSession, setSession } = useAuthStore();

  const currentUser = useGetCurrentUser({ query: { enabled: sessionHydrated, retry: false } });
  const myTenants = useListMyTenants(undefined, { query: { enabled: sessionHydrated && authenticated, retry: false } });
  const logout = useLogout();

  useEffect(() => {
    hydrateSession();
    hydrateTenantSelection();
  }, [hydrateSession, hydrateTenantSelection]);

  useEffect(() => {
    if (currentUser.data) {
      setSession(currentUser.data);
    }
  }, [currentUser.data, setSession]);

  useEffect(() => {
    if (myTenants.data) {
      setTenantOptions(myTenants.data.list ?? []);
    }
  }, [myTenants.data, setTenantOptions]);

  const hasTenantAccess = tenantOptions.length > 0;

  const isSelected = (path: string) => {
    if (path === '/') return pathname === '/';
    return pathname.startsWith(path);
  };

  function closeNavigationMenus() {
    setMobileOpen(false);
    setOrgOpen(false);
  }

  return (
    <header className="glass-header relative z-40 border-b border-border-subtle">
      <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-5">
          <Link
            href="/"
            className="flex w-[220px] shrink-0 items-center gap-3"
            onClick={closeNavigationMenus}
          >
            <PlatformBrandMark
              className="h-9 w-9"
              loading={brandingLoading}
              logoUrl={logoUrl}
              platformName={platformName}
            />
            <div className="min-w-0">
              <div className="max-w-[160px] truncate text-base font-bold tracking-tight text-slate-900">
                {brandingLoading ? <span aria-hidden="true" className="block h-5 w-24" /> : platformName}
              </div>
              <div className="max-w-[180px] truncate text-[10px] font-bold text-slate-400">
                {brandingLoading ? <span aria-hidden="true" className="block h-3 w-28" /> : platformTagline}
              </div>
            </div>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const selected = isSelected(item.path);
              const className = cn(
                'flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-bold transition-colors',
                selected
                  ? 'bg-primary/10 text-primary'
                  : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900',
              );
              return (
                <Link key={item.path} href={item.path} className={className} onClick={() => setOrgOpen(false)}>
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-2.5">
          {hasTenantAccess ? (
            <div className="relative hidden md:block">
              <button
                onClick={() => setOrgOpen(!orgOpen)}
                className="flex items-center gap-2 rounded-lg border border-border-subtle bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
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
                  <div className="absolute right-0 z-40 mt-2 w-48 rounded-lg border border-border-subtle bg-white p-1.5 shadow-[var(--shadow-card-hover)]">
                    {tenantOptions.map((tenant) => (
                      <button
                        key={tenant.id}
                        onClick={() => {
                          void switchTenant(tenant, setSelectedTenant, queryClient);
                          setOrgOpen(false);
                        }}
                        className={cn(
                          'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-bold transition-colors',
                          selectedOrg === tenant.tenantName
                            ? 'bg-primary/10 text-primary'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        )}
                      >
                        {tenant.tenantName}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : null}
          <div className="hidden h-9 items-center rounded-lg border border-border-subtle bg-white px-3 text-xs font-bold text-slate-600 shadow-sm md:flex">
            v{APP_VERSION}
          </div>
          <Tooltip content="GitHub 开源仓库" side="bottom">
            <a
              href={GITHUB_REPOSITORY_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="打开 GitHub 开源仓库"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-white text-slate-500 shadow-sm transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              <Github className="h-4 w-4" />
            </a>
          </Tooltip>
          {isPlatformSuperAdmin(user) ? (
            <Button
              onClick={() => setPlatformOpen(true)}
              className="hidden h-9 rounded-lg sm:inline-flex"
            >
              <Building2 className="h-4 w-4" />
              平台管理
            </Button>
          ) : null}
          {!sessionHydrated ? (
            <div className="h-9 w-[96px] rounded-lg border border-border-subtle bg-white shadow-sm" />
          ) : user ? (
            <div className="flex items-center gap-2 rounded-lg border border-border-subtle bg-white px-2 py-1.5 shadow-sm">
              <div className="flex h-7 w-7 items-center justify-center rounded bg-primary/5 text-primary font-semibold text-sm">
                <UserRound className="h-4 w-4" />
              </div>
              <div className="hidden leading-tight md:block">
                <div className="text-xs font-bold text-slate-800">{user.nickname}</div>
                <div className="text-[10px] font-bold text-slate-400">{getPlatformRoleLabel(user)}</div>
              </div>
              <Tooltip content="退出登录" side="bottom">
                <button
                  className="ml-1 rounded-md p-1 text-slate-400 transition hover:bg-slate-50 hover:text-slate-600"
                  onClick={() => {
                    logout.mutate(undefined, {
                      onSettled: () => {
                        clearSession();
                        window.location.href = '/login';
                      },
                    });
                  }}
                  aria-label="退出登录"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </Tooltip>
            </div>
          ) : (
            <Button asChild variant="primary" className="h-9 rounded-lg px-4">
              <Link href="/login">
                <UserRound className="h-4 w-4" />
                登录
              </Link>
            </Button>
          )}
          <Tooltip content={mobileOpen ? '关闭导航' : '打开导航'} side="bottom">
            <button
              type="button"
              onClick={() => setMobileOpen((open) => !open)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-white text-slate-600 shadow-sm transition hover:bg-slate-50 hover:text-slate-900 md:hidden"
              aria-expanded={mobileOpen}
              aria-label={mobileOpen ? '关闭导航' : '打开导航'}
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </Tooltip>
        </div>
      </div>
      {mobileOpen ? (
        <div className="absolute left-0 right-0 top-16 border-b border-border-subtle bg-white px-4 py-3 shadow-[0_16px_32px_rgba(15,23,42,0.12)] md:hidden">
          <nav className="grid gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const selected = isSelected(item.path);
              return (
                <Link
                  key={item.path}
                  href={item.path}
                  onClick={() => setMobileOpen(false)}
                  className={cn(
                    'flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-bold transition-colors',
                    selected ? 'bg-primary/10 text-primary' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="mt-3 grid gap-2 border-t border-border-subtle pt-3">
            {hasTenantAccess ? (
              <div className="rounded-lg border border-border-subtle bg-slate-50/70 p-2">
                <div className="px-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">工作空间</div>
                <div className="mt-1 grid gap-1">
                  {tenantOptions.map((tenant) => (
                    <button
                      key={tenant.id}
                      type="button"
                      onClick={() => {
                        void switchTenant(tenant, setSelectedTenant, queryClient);
                        setMobileOpen(false);
                      }}
                      className={cn(
                        'flex h-8 items-center rounded-md px-2 text-left text-xs font-bold transition-colors',
                        selectedOrg === tenant.tenantName ? 'bg-white text-primary shadow-sm' : 'text-slate-600 hover:bg-white hover:text-slate-900',
                      )}
                    >
                      {tenant.tenantName}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {isPlatformSuperAdmin(user) ? (
              <Button
                onClick={() => {
                  setMobileOpen(false);
                  setPlatformOpen(true);
                }}
                className="h-9 rounded-lg"
              >
                <Building2 className="h-4 w-4" />
                平台管理
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </header>
  );
}
