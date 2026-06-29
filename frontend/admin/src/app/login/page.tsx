'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LockKeyhole, UserRound, Waypoints } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { Button, Card } from '@/components/ui';
import { setSession } from '@/lib/auth';
import { useLogin } from '@/lib/sdk';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('admin123');
  const login = useLogin();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const response = await login.mutateAsync({
      data: {
        username: username.trim(),
        password,
      },
    });
    if (response.token) {
      setSession(response.token, response.user);
    }
    const redirect = new URLSearchParams(window.location.search).get('redirect');
    router.replace(redirect || '/');
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-10">
      <div className="w-full max-w-5xl overflow-hidden rounded-xl border border-border bg-white shadow-panel">
        <div className="grid min-h-[620px] lg:grid-cols-[0.95fr_1.05fr]">
          <section className="flex flex-col justify-between bg-slate-950 p-8 text-white">
            <div>
              <Link href="/" className="inline-flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-500">
                  <Waypoints className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-base font-semibold">RayFlow</div>
                  <div className="text-xs text-slate-400">Streaming Ops Console</div>
                </div>
              </Link>
              <div className="mt-16">
                <h1 className="text-3xl font-semibold tracking-tight">登录运维控制台</h1>
                <p className="mt-4 max-w-sm text-sm leading-6 text-slate-300">
                  管理实时作业、数据资产、项目空间和运行状态。
                </p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3 text-xs text-slate-300">
              <div className="rounded-lg bg-white/8 p-3">
                <div className="font-semibold text-white">Jobs</div>
                <div className="mt-1">发布运维</div>
              </div>
              <div className="rounded-lg bg-white/8 p-3">
                <div className="font-semibold text-white">Assets</div>
                <div className="mt-1">数据资产</div>
              </div>
              <div className="rounded-lg bg-white/8 p-3">
                <div className="font-semibold text-white">Access</div>
                <div className="mt-1">权限管理</div>
              </div>
            </div>
          </section>

          <section className="flex items-center justify-center bg-slate-50 p-6">
            <Card className="w-full max-w-md p-6">
              <div className="mb-6">
                <h2 className="text-xl font-semibold text-slate-950">账号登录</h2>
                <p className="mt-1 text-sm text-slate-500">使用 RayFlow 账号登录控制台。</p>
              </div>
              <form className="space-y-4" onSubmit={handleSubmit}>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">用户名</span>
                  <div className="relative">
                    <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      className="h-10 w-full rounded-md border border-border bg-white pl-9 pr-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                      autoComplete="username"
                    />
                  </div>
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">密码</span>
                  <div className="relative">
                    <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="h-10 w-full rounded-md border border-border bg-white pl-9 pr-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                      type="password"
                      autoComplete="current-password"
                    />
                  </div>
                </label>
                <Button className="h-10 w-full" type="submit" variant="primary">
                  {login.isPending ? '登录中...' : '登录'}
                </Button>
                {login.error ? (
                  <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {login.error instanceof Error ? login.error.message : '登录失败'}
                  </div>
                ) : null}
              </form>
            </Card>
          </section>
        </div>
      </div>
    </main>
  );
}
