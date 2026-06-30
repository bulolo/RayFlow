'use client';

import { useState } from 'react';
import { Database, Network } from 'lucide-react';
import { FlussPanel } from '@/components/fluss-panel';
import { PaimonPanel } from '@/components/paimon-panel';

export default function CatalogsPage() {
  const [activeTab, setActiveTab] = useState<'paimon' | 'fluss'>('paimon');

  return (
    <main className="space-y-6 px-6 py-6 lg:px-8 animate-in fade-in-50 duration-200">
      <div className="border-b border-slate-200/50 pb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-normal text-slate-900 lg:text-4xl">数据目录</h1>
          <p className="mt-2 text-sm font-medium text-slate-500/90">统一登记、配置和管理流湖仓中的 Paimon 目录与 Fluss 主题。</p>
        </div>

        {/* Premium Glassmorphic Tab Selector */}
        <div className="inline-flex h-11 items-center justify-center rounded-xl bg-slate-100/80 p-1 text-slate-500 backdrop-blur border border-slate-200/50 self-start sm:self-auto shadow-sm">
          <button
            onClick={() => setActiveTab('paimon')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-sm font-bold transition-all duration-200 ${
              activeTab === 'paimon'
                ? 'bg-white text-primary shadow-sm ring-1 ring-slate-200/5'
                : 'hover:text-slate-950 hover:bg-white/40'
            }`}
          >
            <Database className="h-4 w-4" />
            Paimon 湖目录
          </button>
          <button
            onClick={() => setActiveTab('fluss')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-sm font-bold transition-all duration-200 ${
              activeTab === 'fluss'
                ? 'bg-white text-primary shadow-sm ring-1 ring-slate-200/5'
                : 'hover:text-slate-950 hover:bg-white/40'
            }`}
          >
            <Network className="h-4 w-4" />
            Fluss 仓目录
          </button>
        </div>
      </div>

      <div className="mt-6 animate-in fade-in-30 duration-300">
        {activeTab === 'paimon' ? <PaimonPanel /> : <FlussPanel />}
      </div>
    </main>
  );
}
