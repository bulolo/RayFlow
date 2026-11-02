'use client';

import Image from 'next/image';
import { Waypoints } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';

export function PlatformBrandMark({
  className,
  iconClassName,
  loading,
  logoUrl,
  platformName,
}: {
  className?: string;
  iconClassName?: string;
  loading?: boolean;
  logoUrl: string;
  platformName: string;
}) {
  const [failedLogoUrl, setFailedLogoUrl] = useState('');
  const logoFailed = Boolean(logoUrl) && failedLogoUrl === logoUrl;
  const showLogo = Boolean(logoUrl) && !logoFailed;

  return (
    <div
      className={cn(
        'flex items-center justify-center overflow-hidden rounded-lg shadow-sm',
        loading || showLogo ? 'bg-transparent' : 'bg-primary text-white',
        className,
      )}
    >
      {showLogo ? (
        <Image
          alt={`${platformName} Logo`}
          className="h-full w-full object-contain"
          height={96}
          onError={() => setFailedLogoUrl(logoUrl)}
          src={logoUrl}
          unoptimized
          width={96}
        />
      ) : loading ? (
        <span aria-hidden="true" className="h-full w-full" />
      ) : (
        <Waypoints className={cn('h-4 w-4', iconClassName)} />
      )}
    </div>
  );
}
