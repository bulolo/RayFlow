import type { Metadata } from 'next';
import { Providers } from '@/components/providers';
import { ChunkReloadGuard } from '@/components/chunk-reload-guard';
import './globals.css';

export const metadata: Metadata = {
  title: 'RayFlow Admin',
  description: 'Flink、Fluss 与 Paimon 运维控制台',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="font-sans">
        <ChunkReloadGuard />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
