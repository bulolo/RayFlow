import type { Metadata } from 'next';
import './page.css';

export const metadata: Metadata = {
  title: 'RayFlow',
  description: 'Flink, Fluss and Paimon task management platform',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
