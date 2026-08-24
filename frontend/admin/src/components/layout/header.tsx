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
  KeyRound,
  LogOut,
  Menu,
  Network,
  PlayCircle,
  UserRound,
  X,
} from 'lucide-react';
import {
  getListNotificationRecordsQueryKey,
  type ChangePasswordRequest,
  type NotificationRecordResponse,
  type PageResponseNotificationRecordResponse,
  useChangeCurrentUserPassword,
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
import { getErrorMessage } from '@/lib/error-message';
import { switchTenant } from '@/shared/tenant/switch-tenant';
import { Button, Field, Modal, Tooltip } from '@/components/ui';
import { PlatformBrandMark } from '@/shared/platform/brand-mark';
import { usePlatformBranding } from '@/shared/platform/branding-provider';
import { toast } from 'sonner';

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
const IN_APP_NOTIFICATION_CHANNEL_TYPE = 'inapp';
const NOTIFICATION_LIST_PARAMS = { isPager: 1, page: 1, size: NOTIFICATION_LIST_SIZE, channelType: IN_APP_NOTIFICATION_CHANNEL_TYPE };
const NOTIFICATIONS_QUERY_KEY = getListNotificationRecordsQueryKey(NOTIFICATION_LIST_PARAMS);

function HeaderSkeletonBlock({ className }: { className: string }) {
  return <span aria-hidden="true" className={cn('block animate-pulse rounded bg-slate-200/80', className)} />;
}

function HeaderSkeleton({ showOpenSourceInfo = true }: { showOpenSourceInfo?: boolean }) {
  return (
    <header className="glass-header relative z-40 border-b border-border-subtle">
      <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-5">
          <div className="flex w-[220px] shrink-0 items-center gap-3">
            <HeaderSkeletonBlock className="h-9 w-9 rounded-lg" />
            <div className="min-w-0">
              <HeaderSkeletonBlock className="h-5 w-24" />
              <HeaderSkeletonBlock className="mt-1.5 h-3 w-28" />
            </div>
          </div>
          <nav className="hidden items-center gap-1 md:flex">
            {navItems.map((item, index) => (
              <div key={item.path} className="flex h-9 items-center gap-2 rounded-lg px-3">
                <HeaderSkeletonBlock className="h-4 w-4" />
                <HeaderSkeletonBlock className={index === 1 ? 'h-4 w-14' : 'h-4 w-10'} />
              </div>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-2.5">
          <HeaderSkeletonBlock className="hidden h-9 w-28 rounded-lg md:block" />
          <HeaderSkeletonBlock className="hidden h-9 w-16 rounded-lg md:block" />
          <HeaderSkeletonBlock className="h-9 w-9 rounded-lg" />
          {showOpenSourceInfo ? <HeaderSkeletonBlock className="h-9 w-9 rounded-lg" /> : null}
          <HeaderSkeletonBlock className="h-9 w-[96px] rounded-lg" />
          <HeaderSkeletonBlock className="h-9 w-9 rounded-lg md:hidden" />
        </div>
      </div>
    </header>
  );
}

function buildNotificationPage(
  current: PageResponseNotificationRecordResponse | undefined,
  list: NotificationRecordResponse[],
): PageResponseNotificationRecordResponse {
  return {
    ...current,
    list,
    pagination: current?.pagination ?? {
      isPager: 1,
      page: 1,
      size: NOTIFICATION_LIST_SIZE,
      total: list.length,
      pages: 1,
    },
  };
}

export function Header() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [orgOpen, setOrgOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [headerBootstrapped, setHeaderBootstrapped] = useState(false);
  const [headerSkeletonDelayElapsed, setHeaderSkeletonDelayElapsed] = useState(false);
  const [passwordForm, setPasswordForm] = useState<ChangePasswordRequest & { confirmPassword: string }>({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const notificationsRef = useRef<HTMLDivElement | null>(null);
  const orgMenuRef = useRef<HTMLDivElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const { hideOpenSourceInfo, loading: brandingLoading, logoUrl, platformName, platformTagline } = usePlatformBranding();

  const setPlatformOpen = useUIStore((state) => state.setPlatformOpen);
  const { selectedOrg, selectedTenantSlug, setSelectedTenant, setTenantOptions, tenantOptions, hydrateTenantSelection } = useTenantStore();
  const { authenticated, sessionHydrated, hydrateSession, user, clearSession, setSession } = useAuthStore();

  const currentUser = useGetCurrentUser({ query: { enabled: sessionHydrated, retry: false } });
  const myTenants = useListMyTenants(undefined, { query: { enabled: sessionHydrated && authenticated, retry: false } });
  const tenantReady = Boolean(
    sessionHydrated
      && authenticated
      && !myTenants.isLoading
      && selectedTenantSlug
      && tenantOptions.some((tenant) => tenant.tenantSlug === selectedTenantSlug),
  );
  const {
    data: notificationsData,
    isLoading: notificationsLoading,
    refetch: refetchNotifications,
  } = useListNotificationRecords(
    NOTIFICATION_LIST_PARAMS,
    {
      query: {
        enabled: tenantReady,
        refetchInterval: notificationsOpen ? 30000 : false,
        refetchOnWindowFocus: false,
      },
    },
  );
  const notifications = notificationsData?.list ?? [];
  const logout = useLogout();
  const changePassword = useChangeCurrentUserPassword();
  const unreadCount = notifications.filter((item) => !item.readAt).length;
  const hasTenantAccess = tenantOptions.length > 0;
  const tenantLoading = authenticated && myTenants.isLoading && !hasTenantAccess;
  const userLoading = authenticated && !user && !currentUser.isError;
  const headerBootstrapLoading = !sessionHydrated
    || currentUser.isLoading
    || currentUser.isFetching
    || brandingLoading
    || tenantLoading
    || userLoading
    || !headerSkeletonDelayElapsed;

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
    const timeout = window.setTimeout(() => setHeaderSkeletonDelayElapsed(true), 260);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    if (currentUser.data) {
      setSession(currentUser.data);
    }
  }, [currentUser.data, setSession]);

  useEffect(() => {
    if (!headerBootstrapLoading) {
      const timeout = window.setTimeout(() => setHeaderBootstrapped(true), 0);
      return () => window.clearTimeout(timeout);
    }
  }, [headerBootstrapLoading]);

  useEffect(() => {
    if (myTenants.data) {
      setTenantOptions(myTenants.data.list ?? []);
    }
  }, [myTenants.data, setTenantOptions]);

  useEffect(() => {
    if (!tenantReady || !selectedTenantSlug) return;
    const params = new URLSearchParams({ channelType: IN_APP_NOTIFICATION_CHANNEL_TYPE });
    params.set('tenantSlug', selectedTenantSlug);
    const query = `?${params.toString()}`;
    const source = new EventSource(`${API_BASE_URL}/api/notifications/stream${query}`, { withCredentials: true });

    source.addEventListener('notification', (event) => {
      try {
        const record = JSON.parse((event as MessageEvent).data) as NotificationRecordResponse;
        if (record.channelType !== IN_APP_NOTIFICATION_CHANNEL_TYPE) {
          return;
        }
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
  }, [queryClient, refetchNotifications, selectedTenantSlug, tenantReady]);

  useEffect(() => {
    if (!orgOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && orgMenuRef.current?.contains(target)) {
        return;
      }
      setOrgOpen(false);
    }
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [orgOpen]);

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

  useEffect(() => {
    if (!userMenuOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && userMenuRef.current?.contains(target)) {
        return;
      }
      setUserMenuOpen(false);
    }
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [userMenuOpen]);

  if (!headerBootstrapped) {
    return <HeaderSkeleton showOpenSourceInfo={!hideOpenSourceInfo} />;
  }

  const isSelected = (path: string) => {
    if (path === '/') return pathname === '/';
    return pathname.startsWith(path);
  };

  function closeNavigationMenus() {
    setMobileOpen(false);
    setOrgOpen(false);
    setNotificationsOpen(false);
    setUserMenuOpen(false);
  }

  function closePasswordModal() {
    setPasswordOpen(false);
    setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
  }

  async function handleChangePassword() {
    if (changePasswordDisabled) {
      return;
    }
    try {
      await changePassword.mutateAsync({
        data: {
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
        },
      });
      toast.success('密码已修改');
      closePasswordModal();
    } catch (error) {
      toast.error(getErrorMessage(error, '修改密码失败'));
    }
  }

  const currentPasswordError = !passwordForm.currentPassword.trim() ? '当前密码不能为空' : '';
  const newPasswordError = !passwordForm.newPassword.trim()
    ? '新密码不能为空'
    : passwordForm.newPassword.length < 8
      ? '新密码至少 8 位'
      : '';
  const confirmPasswordError = passwordForm.newPassword !== passwordForm.confirmPassword ? '两次密码输入不一致' : '';
  const changePasswordDisabled = Boolean(currentPasswordError || newPasswordError || confirmPasswordError);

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
                {brandingLoading ? <HeaderSkeletonBlock className="h-5 w-24" /> : platformName}
              </div>
              <div className="max-w-[180px] truncate text-[10px] font-bold text-slate-400">
                {brandingLoading ? <HeaderSkeletonBlock className="h-3 w-28" /> : platformTagline}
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
          {tenantLoading ? (
            <HeaderSkeletonBlock className="hidden h-9 w-28 rounded-lg md:block" />
          ) : hasTenantAccess ? (
            <div ref={orgMenuRef} className="relative hidden md:block">
              <button
                onClick={() => {
                  setOrgOpen(!orgOpen);
                  setNotificationsOpen(false);
                  setUserMenuOpen(false);
                }}
                className="flex items-center gap-2 rounded-lg border border-border-subtle bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50"
              >
                <div className="flex h-5 w-5 items-center justify-center rounded bg-primary/5 text-primary">
                  <Network className="h-3.5 w-3.5" />
                </div>
                <span>{selectedOrg}</span>
                <ChevronRight className="h-3 w-3 rotate-90 text-slate-400" />
              </button>

              {orgOpen && (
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
              )}
            </div>
          ) : null}
          <div className="hidden h-9 items-center rounded-lg border border-border-subtle bg-white px-3 text-xs font-bold text-slate-600 shadow-sm md:flex">
            v{APP_VERSION}
          </div>
          {userLoading ? (
            <HeaderSkeletonBlock className="h-9 w-9 rounded-lg" />
          ) : authenticated ? (
            <div ref={notificationsRef} className="relative">
              <Tooltip content="站内通知" side="bottom">
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen((open) => !open);
                    setOrgOpen(false);
                    setUserMenuOpen(false);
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
                        <div className="mt-0.5 text-[11px] font-semibold text-slate-400">最近 20 条告警与系统通知</div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => markAllNotificationsRead.mutate({ params: { channelType: IN_APP_NOTIFICATION_CHANNEL_TYPE } })}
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
                                  <span className={cn('shrink-0 text-[10px] font-bold', unread ? 'text-primary' : 'text-slate-400')}>
                                    {unread ? '未读' : '已读'}
                                  </span>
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
          {userLoading ? (
            <HeaderSkeletonBlock className="h-9 w-[96px] rounded-lg" />
          ) : user ? (
            <div ref={userMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen((open) => !open);
                  setOrgOpen(false);
                  setNotificationsOpen(false);
                }}
                className="flex items-center gap-2 rounded-lg border border-border-subtle bg-white px-2 py-1.5 shadow-sm transition hover:bg-slate-50"
                aria-expanded={userMenuOpen}
                aria-label="打开用户菜单"
              >
                <div className="flex h-7 w-7 items-center justify-center rounded bg-primary/5 text-primary font-semibold text-sm">
                  <UserRound className="h-4 w-4" />
                </div>
                <div className="hidden leading-tight md:block">
                  <div className="text-xs font-bold text-slate-800">{user.nickname}</div>
                  <div className="text-[10px] font-bold text-slate-400">{getPlatformRoleLabel(user)}</div>
                </div>
                <ChevronRight className="hidden h-3 w-3 rotate-90 text-slate-400 md:block" />
              </button>
              {userMenuOpen ? (
                <div className="absolute right-0 z-40 mt-2 w-44 overflow-hidden rounded-lg border border-border-subtle bg-white p-1.5 shadow-[var(--shadow-card-hover)]">
                  <button
                    type="button"
                    className="flex h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
                    onClick={() => {
                      setUserMenuOpen(false);
                      setPasswordOpen(true);
                    }}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    修改密码
                  </button>
                  <button
                    type="button"
                    className="flex h-9 w-full items-center gap-2 rounded-md px-2.5 text-left text-xs font-bold text-rose-600 transition hover:bg-rose-50 hover:text-rose-700"
                    onClick={() => {
                      setUserMenuOpen(false);
                      logout.mutate(undefined, {
                        onSettled: () => {
                          clearSession();
                          window.location.href = '/login';
                        },
                      });
                    }}
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    退出登录
                  </button>
                </div>
              ) : null}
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
      <Modal
        open={passwordOpen}
        onOpenChange={(open) => {
          if (!open) closePasswordModal();
        }}
        title="修改密码"
        description="修改当前登录账号的密码。"
        submitLabel="保存"
        closeDisabled={changePassword.isPending}
        submitDisabled={changePassword.isPending || changePasswordDisabled}
        onSubmit={() => void handleChangePassword()}
        size="compact"
      >
        <div className="grid gap-4">
          <Field
            label="当前密码"
            type="password"
            value={passwordForm.currentPassword}
            error={currentPasswordError}
            required
            autoComplete="off"
            onChange={(event) => setPasswordForm((current) => ({ ...current, currentPassword: event.target.value }))}
          />
          <Field
            label="新密码"
            type="password"
            value={passwordForm.newPassword}
            error={newPasswordError}
            required
            autoComplete="new-password"
            placeholder="至少 8 位"
            onChange={(event) => setPasswordForm((current) => ({ ...current, newPassword: event.target.value }))}
          />
          <Field
            label="确认密码"
            type="password"
            value={passwordForm.confirmPassword}
            error={confirmPasswordError}
            required
            autoComplete="new-password"
            onChange={(event) => setPasswordForm((current) => ({ ...current, confirmPassword: event.target.value }))}
          />
        </div>
      </Modal>
    </header>
  );
}
