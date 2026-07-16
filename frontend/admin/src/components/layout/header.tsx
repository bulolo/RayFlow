'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Building2,
  Calendar,
  ChevronRight,
  DatabaseZap,
  Gauge,
  Github,
  Inbox,
  LogOut,
  Menu,
  Network,
  PlayCircle,
  UserRound,
  X,
} from 'lucide-react';
import {
  getListNotificationRecordsQueryKey,
  type NotificationRecordResponse,
  type PageResponseNotificationRecordResponse,
  useGetCurrentUser,
  useListMyTenants,
  useListNotificationRecords,
  useLogout,
  useMarkAllNotificationRecordsRead,
  useMarkNotificationRecordRead,
} from '@/shared/api';
import { getPlatformRoleLabel, isPlatformSuperAdmin } from '@/shared/auth/roles';
import { useAuthStore } from '@/stores/auth-store';
import { useTenantStore } from '@/stores/tenant-store';
import { useUIStore } from '@/stores/ui-store';
import { APP_VERSION } from '@/lib/config/app';
import { cn } from '@/lib/utils';
import { formatBackendUtcDateTime } from '@/lib/date';
import { getStoredTenantSlug } from '@/shared/tenant/storage';
import { switchTenant } from '@/shared/tenant/switch-tenant';
import { Badge, Button, Tooltip } from '@/components/ui';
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
const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? '';
const NOTIFICATION_LIST_SIZE = 20;
const NOTIFICATION_LIST_PARAMS = { isPager: 0, size: NOTIFICATION_LIST_SIZE };
const NOTIFICATIONS_QUERY_KEY = getListNotificationRecordsQueryKey(NOTIFICATION_LIST_PARAMS);

function buildNotificationPage(
  current: PageResponseNotificationRecordResponse | undefined,
  list: NotificationRecordResponse[],
): PageResponseNotificationRecordResponse {
  return {
    ...current,
    list,
    pagination: current?.pagination ?? {
      isPager: 0,
      page: 1,
      size: NOTIFICATION_LIST_SIZE,
      total: list.length,
      pages: 1,
    },
  };
}

function deliveryStatusMeta(status?: string, channelType?: string) {
  if (status === 'FAILED') {
    return { label: '发送失败', tone: 'danger' as const };
  }
  if (status === 'PENDING') {
    return { label: '发送中', tone: 'warning' as const };
  }
  if (channelType === 'inapp') {
    return { label: '已记录', tone: 'info' as const };
  }
  return { label: '发送成功', tone: 'success' as const };
}

export function Header() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [orgOpen, setOrgOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const { hideOpenSourceInfo, loading: brandingLoading, logoUrl, platformName, platformTagline } = usePlatformBranding();

  const setPlatformOpen = useUIStore((state) => state.setPlatformOpen);
  const { selectedOrg, selectedTenantSlug, setSelectedTenant, setTenantOptions, tenantOptions, hydrateTenantSelection } = useTenantStore();
  const { authenticated, sessionHydrated, hydrateSession, user, clearSession, setSession } = useAuthStore();

  const currentUser = useGetCurrentUser({ query: { enabled: sessionHydrated, retry: false } });
  const myTenants = useListMyTenants(undefined, { query: { enabled: sessionHydrated && authenticated, retry: false } });
  const {
    data: notificationsData,
    isLoading: notificationsLoading,
    refetch: refetchNotifications,
  } = useListNotificationRecords(
    NOTIFICATION_LIST_PARAMS,
    {
      query: {
        enabled: sessionHydrated && authenticated,
        refetchInterval: notificationsOpen ? 30000 : false,
        refetchOnWindowFocus: false,
      },
    },
  );
  const notifications = notificationsData?.list ?? [];
  const logout = useLogout();
  const unreadCount = notifications.filter((item) => !item.readAt).length;

  const markNotificationRead = useMarkNotificationRecordRead({
    mutation: {
      onSuccess: (record) => {
        queryClient.setQueryData<PageResponseNotificationRecordResponse>(NOTIFICATIONS_QUERY_KEY, (current) =>
          buildNotificationPage(
            current,
            (current?.list ?? []).map((item) => item.id === record.id ? { ...item, ...record } : item),
          ),
        );
      },
    },
  });

  const markAllNotificationsRead = useMarkAllNotificationRecordsRead({
    mutation: {
      onSuccess: () => {
        const readAt = new Date().toISOString();
        queryClient.setQueryData<PageResponseNotificationRecordResponse>(NOTIFICATIONS_QUERY_KEY, (current) =>
          buildNotificationPage(
            current,
            (current?.list ?? []).map((item) => ({ ...item, readAt: item.readAt ?? readAt })),
          ),
        );
      },
    },
  });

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

  useEffect(() => {
    if (!sessionHydrated || !authenticated) return;
    const tenantSlug = selectedTenantSlug ?? getStoredTenantSlug();
    const query = tenantSlug ? `?tenantSlug=${encodeURIComponent(tenantSlug)}` : '';
    const source = new EventSource(`${API_BASE_URL}/api/notifications/stream${query}`, { withCredentials: true });

    source.addEventListener('notification', (event) => {
      try {
        const record = JSON.parse((event as MessageEvent).data) as NotificationRecordResponse;
        queryClient.setQueryData<PageResponseNotificationRecordResponse>(
          NOTIFICATIONS_QUERY_KEY,
          (current) => buildNotificationPage(
            current,
            [record, ...(current?.list ?? []).filter((item) => item.id !== record.id)].slice(0, NOTIFICATION_LIST_SIZE),
          ),
        );
      } catch {
        void refetchNotifications();
      }
    });
    source.onerror = () => {
      void refetchNotifications();
    };
    return () => source.close();
  }, [authenticated, queryClient, refetchNotifications, selectedTenantSlug, sessionHydrated]);

  useEffect(() => {
    if (!notificationsOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && notificationsRef.current?.contains(target)) {
        return;
      }
      setNotificationsOpen(false);
    }
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [notificationsOpen]);

  const hasTenantAccess = tenantOptions.length > 0;

  const isSelected = (path: string) => {
    if (path === '/') return pathname === '/';
    return pathname.startsWith(path);
  };

  function closeNavigationMenus() {
    setMobileOpen(false);
    setOrgOpen(false);
    setNotificationsOpen(false);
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
          {!hideOpenSourceInfo ? (
            <div className="hidden h-9 items-center rounded-lg border border-border-subtle bg-white px-3 text-xs font-bold text-slate-600 shadow-sm md:flex">
              v{APP_VERSION}
            </div>
          ) : null}
          {sessionHydrated && authenticated ? (
            <div ref={notificationsRef} className="relative">
              <Tooltip content="站内通知" side="bottom">
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen((open) => !open);
                    setOrgOpen(false);
                  }}
                  className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-border-subtle bg-white text-slate-500 shadow-sm transition-colors hover:bg-slate-50 hover:text-slate-900"
                  aria-label="站内通知"
                  aria-expanded={notificationsOpen}
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount ? (
                    <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-4 text-white">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  ) : null}
                </button>
              </Tooltip>
              {notificationsOpen ? (
                <>
                  <div className="absolute right-0 z-40 mt-2 w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-lg border border-border-subtle bg-white shadow-[var(--shadow-card-hover)]">
                    <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
                      <div>
                        <div className="text-sm font-bold text-slate-900">站内通知</div>
                        <div className="mt-0.5 text-[11px] font-semibold text-slate-400">最近 20 条告警、系统通知与发送记录</div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => markAllNotificationsRead.mutate()}
                          disabled={!unreadCount || markAllNotificationsRead.isPending}
                          className="rounded-md px-2 py-1 text-[11px] font-bold text-slate-500 transition hover:bg-slate-50 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          全部已读
                        </button>
                        <button
                          type="button"
                          onClick={() => void refetchNotifications()}
                          className="rounded-md px-2 py-1 text-[11px] font-bold text-primary transition hover:bg-primary/10"
                        >
                          刷新
                        </button>
                      </div>
                    </div>
                    <div className="max-h-[420px] overflow-y-auto p-2">
                      {notificationsLoading ? (
                        <div className="space-y-2">
                          {Array.from({ length: 4 }).map((_, index) => (
                            <div key={index} className="h-16 animate-pulse rounded-lg bg-slate-50" />
                          ))}
                        </div>
                      ) : notifications.length ? (
                        <div className="space-y-1.5">
                          {notifications.map((item) => {
                            const record = item;
                            const unread = !record.readAt;
                            const deliveryMeta = deliveryStatusMeta(record.deliveryStatus, record.channelType);
                            const deliveryBadge = (
                              <Badge tone={deliveryMeta.tone} className="shrink-0 px-1.5 py-0 text-[10px] leading-4">
                                {deliveryMeta.label}
                              </Badge>
                            );
                            return (
                              <button
                                key={record.id}
                                type="button"
                                onClick={() => {
                                  if (record.id && unread) {
                                    markNotificationRead.mutate({ id: record.id });
                                  }
                                }}
                                className={cn(
                                  'w-full rounded-lg border px-3 py-2.5 text-left text-xs transition hover:border-slate-300 hover:bg-slate-50/60',
                                  unread ? 'border-primary/25 bg-primary/[0.03]' : 'border-border-subtle bg-white',
                                )}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    {unread ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" /> : null}
                                    <div className={cn('line-clamp-1 font-bold', unread ? 'text-slate-950' : 'text-slate-700')}>{record.title}</div>
                                  </div>
                                  {record.deliveryStatus === 'FAILED' && record.deliveryError ? (
                                    <Tooltip content={record.deliveryError} side="left">
                                      {deliveryBadge}
                                    </Tooltip>
                                  ) : deliveryBadge}
                                </div>
                                <div className="mt-1 line-clamp-2 whitespace-pre-line text-[11px] font-medium leading-5 text-slate-500">
                                  {record.content || '无通知内容'}
                                </div>
                                <div className="mt-2 flex items-center justify-between gap-2 text-[10px] font-bold text-slate-400">
                                  <span className="truncate">{record.channelName || '站内通知'} · {unread ? '未读' : '已读'}</span>
                                  <span>{formatBackendUtcDateTime(record.createdAt)}</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="flex min-h-36 flex-col items-center justify-center rounded-lg bg-slate-50 px-4 text-center">
                          <Inbox className="h-6 w-6 text-slate-300" />
                          <div className="mt-2 text-xs font-bold text-slate-500">暂无站内通知</div>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
          {!hideOpenSourceInfo ? (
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
          ) : null}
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
