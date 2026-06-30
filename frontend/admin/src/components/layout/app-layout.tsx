'use client';

import { Sidebar } from './sidebar';
import { Header } from './header';
import { SettingsModal } from '../settings-modal';
import { PlatformModal } from '../platform-modal';

interface AppLayoutProps {
  children: React.ReactNode;
}

export function AppLayout({ children }: AppLayoutProps) {
  return (
    <div className="min-h-screen bg-background">
      <Sidebar />
      <div className="lg:pl-56">
        <Header />
        {children}
      </div>
      <SettingsModal />
      <PlatformModal />
    </div>
  );
}
