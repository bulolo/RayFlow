'use client';

import { Sidebar } from './sidebar';
import { Header } from './header';
import { SettingsModal } from '../settings-modal';

interface AppLayoutProps {
  children: React.ReactNode;
}

export function AppLayout({ children }: AppLayoutProps) {
  return (
    <div className="min-h-screen">
      <Sidebar />
      <div className="lg:pl-72">
        <Header />
        {children}
      </div>
      <SettingsModal />
    </div>
  );
}
