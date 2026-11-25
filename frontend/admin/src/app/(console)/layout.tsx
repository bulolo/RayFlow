import { AppLayout } from '@/components/layout/app-layout';
import { Platform } from '@/features/platform';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AppLayout>
      {children}
      <Platform />
    </AppLayout>
  );
}
