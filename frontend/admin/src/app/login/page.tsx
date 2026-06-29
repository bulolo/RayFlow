'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LockKeyhole, UserRound, Waypoints } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { Button, Card } from '@/components/ui';
import { useUIStore } from '@/lib/store';
import { useLogin } from '@/lib/sdk';

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('admin123');
  const login = useLogin();
  const { setSession } = useUIStore();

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
      <div className="w-full max-w-5xl overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-[0_24px_70px_rgba(15,23,42,0.07),0_1px_3px_rgba(15,23,42,0.02)]">
        <div className="grid min-h-[620px] lg:grid-cols-[0.95fr_1.05fr]">
          {/* 左侧：品牌展示与数据流动动效区 */}
          <section className="relative overflow-hidden flex flex-col justify-between bg-slate-950 p-10 text-white">
            {/* 动态流动数据网格与光晕 */}
            <div className="absolute inset-0 data-stream-bg opacity-45 pointer-events-none" />
            <div className="absolute top-[-100px] right-[-100px] w-[350px] h-[350px] rounded-full bg-primary/20 blur-[90px] pointer-events-none animate-pulse" />
            <div className="absolute bottom-[-50px] left-[-50px] w-[250px] h-[250px] rounded-full bg-blue-500/10 blur-[80px] pointer-events-none" />
            
            <div className="relative z-10">
              <Link href="/" className="inline-flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-primary to-blue-600 shadow-md">
                  <Waypoints className="h-5 w-5 text-white" />
                </div>
                <div>
                  <div className="text-base font-bold tracking-tight text-white">RayFlow</div>
                  <div className="text-[10px] font-bold tracking-wider text-slate-400">湖仓湖流一体</div>
                </div>
              </Link>
              <div className="mt-20">
                <h1 className="text-3xl font-bold tracking-tight leading-tight">登录流计算任务管理平台</h1>
                <p className="mt-4 max-w-sm text-sm leading-6 text-slate-300 font-medium opacity-90">
                  RayFlow 湖仓与湖流一体流计算任务管理平台，提供流处理作业生命周期的统一调度、计算节点编排及实时数据管道管控。
                </p>
              </div>
            </div>

            <div className="relative z-10 grid grid-cols-3 gap-3.5 text-xs text-slate-300">
              <div className="rounded-xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
                <div className="font-semibold text-white mb-0.5">湖仓一体</div>
                <div className="text-[10px] text-slate-400 font-medium">Paimon 目录治理</div>
              </div>
              <div className="rounded-xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
                <div className="font-semibold text-white mb-0.5">湖流一体</div>
                <div className="text-[10px] text-slate-400 font-medium">Fluss 实时管道</div>
              </div>
              <div className="rounded-xl bg-white/5 border border-white/10 p-3.5 backdrop-blur-sm">
                <div className="font-semibold text-white mb-0.5">极速作业</div>
                <div className="text-[10px] text-slate-400 font-medium">Flink 调度计算</div>
              </div>
            </div>
          </section>

          {/* 右侧：纯净登录表单区 */}
          <section className="flex flex-col justify-between items-center bg-white p-8 sm:p-12 lg:p-14">
            <div /> {/* 顶部对齐占位 */}
            
            <div className="w-full max-w-sm my-auto space-y-7">
              <div>
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">账号登录</h2>
                <p className="mt-2 text-xs font-semibold text-slate-400">使用 RayFlow 账号登录任务管理平台。</p>
              </div>
              
              <form className="space-y-4.5" onSubmit={handleSubmit}>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">用户名</span>
                  <div className="relative">
                    <UserRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition duration-150 focus:border-primary/80 focus:ring-4 focus:ring-primary/10 font-medium"
                      autoComplete="username"
                      placeholder="请输入用户名"
                    />
                  </div>
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-500">密码</span>
                  <div className="relative">
                    <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm placeholder-slate-400 outline-none transition duration-150 focus:border-primary/80 focus:ring-4 focus:ring-primary/10 font-medium"
                      type="password"
                      autoComplete="current-password"
                      placeholder="请输入密码"
                    />
                  </div>
                </label>

                <Button className="h-10 w-full rounded-lg text-sm font-semibold shadow-sm mt-2" type="submit" variant="primary">
                  {login.isPending ? '登录中...' : '安全登录'}
                </Button>

                {login.error ? (
                  <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 font-medium">
                    {login.error instanceof Error ? login.error.message : '登录失败'}
                  </div>
                ) : null}
              </form>
            </div>

            {/* 底部 Copyright */}
            <div className="text-center text-[10px] font-semibold text-slate-400 pt-4">
              <span>© 2026 RayFlow Team · 湖仓与湖流一体化计算平台</span>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
