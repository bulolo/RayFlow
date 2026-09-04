'use client';

import Link from 'next/link';
import { Eye, EyeOff, LockKeyhole, UserRound } from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui';
import { useLogin } from '@/shared/api';
import { getErrorMessage } from '@/lib/error-message';
import { safeLoginRedirect } from '@/shared/auth/redirect';
import { readRememberedLogins, type RememberedLogin, saveRememberedLogin } from '@/shared/auth/remembered-logins';
import { PlatformBrandMark } from '@/shared/platform/brand-mark';
import { usePlatformBranding } from '@/shared/platform/branding-provider';

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [rememberPassword, setRememberPassword] = useState(false);
  const [rememberedLogins, setRememberedLogins] = useState<RememberedLogin[]>([]);
  const submittingRef = useRef(false);
  const login = useLogin();
  const { loading: brandingLoading, logoUrl, platformName, platformTagline } = usePlatformBranding();

  useEffect(() => {
    const logins = readRememberedLogins(window.localStorage);
    const frame = window.requestAnimationFrame(() => {
      setRememberedLogins(logins);
      const latest = logins[0];
      if (latest) {
        setUsername(latest.username);
        setPassword(latest.password ?? '');
        setRememberPassword(Boolean(latest.password));
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  function handleUsernameChange(value: string) {
    setUsername(value);
    const remembered = rememberedLogins.find((login) => login.username === value.trim());
    setPassword(remembered?.password ?? '');
    setRememberPassword(Boolean(remembered?.password));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;
    submittingRef.current = true;
    try {
      await login.mutateAsync({
        data: {
          username: username.trim(),
          password,
        },
      });
      try {
        saveRememberedLogin(window.localStorage, username, password, rememberPassword);
      } catch {
        // Login must still succeed when browser storage is unavailable.
      }
      const redirect = new URLSearchParams(window.location.search).get('redirect');
      // Force a fresh document request after Set-Cookie. A client-side route
      // transition can reuse the login redirect prefetched before authentication.
      window.location.replace(safeLoginRedirect(redirect));
    } catch (error) {
      submittingRef.current = false;
      toast.error(getErrorMessage(error, '登录失败，请稍后重试'));
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-3 py-4 sm:px-5 sm:py-8 lg:py-10">
      <div className="w-full max-w-md overflow-hidden rounded-lg border border-border-subtle bg-white shadow-[var(--shadow-modal)] lg:max-w-5xl">
        <div className="grid lg:min-h-[620px] lg:grid-cols-[0.92fr_1.08fr]">
          <section className="flex flex-col gap-5 border-b border-border-subtle bg-slate-950 p-5 text-white sm:gap-8 sm:p-8 lg:grid lg:min-h-[620px] lg:grid-rows-[40px_1fr_auto] lg:gap-0 lg:border-b-0 lg:border-r lg:p-10">
            <Link href="/" prefetch={false} className="inline-flex w-[292px] max-w-full items-center gap-3">
              <PlatformBrandMark
                className="h-10 w-10"
                iconClassName="h-5 w-5 text-white"
                loading={brandingLoading}
                logoUrl={logoUrl}
                platformName={platformName}
              />
              <div className="min-w-0">
                <div className="max-w-[220px] truncate text-base font-bold tracking-tight text-white">
                  {brandingLoading ? <span aria-hidden="true" className="block h-5 w-24" /> : platformName}
                </div>
                <div className="label-xs mt-1 max-w-[240px] truncate text-slate-400">
                  {brandingLoading ? <span aria-hidden="true" className="block h-3 w-28" /> : platformTagline}
                </div>
              </div>
            </Link>

            <div className="lg:pt-16">
              <h1 className="text-2xl font-bold leading-tight tracking-tight sm:text-3xl lg:min-h-[72px]">
                {brandingLoading ? <span aria-hidden="true" className="block h-9 w-64" /> : `登录 ${platformName} 控制台`}
              </h1>
              <p className="mt-4 hidden min-h-[96px] max-w-sm text-sm font-medium leading-6 text-slate-300 opacity-90 sm:block">
                {brandingLoading ? (
                  <span aria-hidden="true" className="block space-y-2">
                    <span className="block h-4 w-full" />
                    <span className="block h-4 w-11/12" />
                    <span className="block h-4 w-9/12" />
                  </span>
                ) : (
                  `${platformName} 湖仓与湖流一体流计算任务管理平台，提供流处理作业生命周期的统一调度、计算节点编排及实时数据管道管控。`
                )}
              </p>
            </div>

            <div className="hidden grid-cols-2 gap-3 text-xs text-slate-300 sm:grid xl:grid-cols-3">
              <div className="min-h-[68px] rounded-lg border border-white/10 bg-white/5 p-3.5">
                <div className="truncate font-semibold text-white mb-0.5">湖仓一体</div>
                <div className="truncate text-[10px] text-slate-400 font-medium">Paimon 目录治理</div>
              </div>
              <div className="min-h-[68px] rounded-lg border border-white/10 bg-white/5 p-3.5">
                <div className="truncate font-semibold text-white mb-0.5">湖流一体</div>
                <div className="truncate text-[10px] text-slate-400 font-medium">Fluss 实时管道</div>
              </div>
              <div className="min-h-[68px] rounded-lg border border-white/10 bg-white/5 p-3.5">
                <div className="truncate font-semibold text-white mb-0.5">OLAP 分析</div>
                <div className="truncate text-[10px] text-slate-400 font-medium">StarRocks 加速</div>
              </div>
              <div className="min-h-[68px] rounded-lg border border-white/10 bg-white/5 p-3.5">
                <div className="truncate font-semibold text-white mb-0.5">云原生部署</div>
                <div className="truncate text-[10px] text-slate-400 font-medium">K8s 应用编排</div>
              </div>
              <div className="min-h-[68px] rounded-lg border border-white/10 bg-white/5 p-3.5">
                <div className="truncate font-semibold text-white mb-0.5">流批计算</div>
                <div className="truncate text-[10px] text-slate-400 font-medium">Flink 作业治理</div>
              </div>
              <div className="min-h-[68px] rounded-lg border border-white/10 bg-white/5 p-3.5">
                <div className="truncate font-semibold text-white mb-0.5">任务编排</div>
                <div className="truncate text-[10px] text-slate-400 font-medium">批任务周期调度</div>
              </div>
            </div>
          </section>

          <section className="flex flex-col items-center justify-center bg-white p-5 sm:p-8 lg:justify-between lg:p-14">
            <div className="hidden lg:block" />

            <div className="my-auto w-full max-w-sm space-y-6 sm:space-y-7">
              <div>
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">账号登录</h2>
                <p className="mt-2 min-h-4 text-xs font-semibold text-slate-400">
                  {brandingLoading ? <span aria-hidden="true" className="block h-4 w-40" /> : `使用 ${platformName} 账号登录控制台。`}
                </p>
              </div>

              <form className="space-y-4" onSubmit={handleSubmit}>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">用户名或邮箱</span>
                  <div className="relative">
                    <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={username}
                      onChange={(event) => handleUsernameChange(event.target.value)}
                      className="h-10 w-full rounded-lg border border-border bg-white pl-9 pr-3 text-sm font-medium placeholder-slate-400 outline-none transition duration-150 focus:border-primary focus:ring-2 focus:ring-primary/15"
                      autoComplete="username"
                      list="remembered-login-accounts"
                      placeholder="请输入用户名或邮箱"
                    />
                    <datalist id="remembered-login-accounts">
                      {rememberedLogins.map((login) => <option key={login.username} value={login.username} />)}
                    </datalist>
                  </div>
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">密码</span>
                  <div className="relative">
                    <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="h-10 w-full rounded-lg border border-border bg-white pl-9 pr-10 text-sm font-medium placeholder-slate-400 outline-none transition duration-150 focus:border-primary focus:ring-2 focus:ring-primary/15"
                      type={passwordVisible ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="请输入密码"
                    />
                    <button
                      type="button"
                      className="absolute right-2 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                      aria-label={passwordVisible ? '隐藏密码' : '显示密码'}
                      aria-pressed={passwordVisible}
                      onClick={() => setPasswordVisible((visible) => !visible)}
                    >
                      {passwordVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </label>

                <label className="flex w-full cursor-pointer items-center justify-start gap-2 text-xs font-medium text-slate-500">
                  <input
                    checked={rememberPassword}
                    className="h-4 w-4 shrink-0 rounded border-border accent-primary"
                    onChange={(event) => setRememberPassword(event.target.checked)}
                    type="checkbox"
                  />
                  <span>
                    <span className="font-semibold text-slate-600">记住密码</span>
                    <span className="ml-1 text-slate-400">仅建议在可信设备上使用</span>
                  </span>
                </label>

                <Button
                  className="h-10 w-full rounded-lg text-sm font-semibold shadow-sm mt-2"
                  type="submit"
                  variant="primary"
                  disabled={login.isPending}
                >
                  {login.isPending ? '登录中...' : '安全登录'}
                </Button>

                {login.error ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 font-medium">
                    {login.error instanceof Error ? login.error.message : '登录失败'}
                  </div>
                ) : null}
              </form>
            </div>

            <div className="mt-6 min-h-7 pt-2 text-center text-[10px] font-semibold text-slate-400 lg:mt-0 lg:pt-4">
              <span>
                {brandingLoading ? (
                  <span aria-hidden="true" className="block h-3 w-56 max-w-full sm:w-64" />
                ) : (
                  `© 2026 ${platformName} Team · 湖仓与湖流一体化计算平台`
                )}
              </span>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
