'use client';

import { Waypoints } from 'lucide-react';
import { cn } from '@/lib/utils';

function logoBackgroundImage(logoUrl: string) {
  return `url("${logoUrl.replaceAll('"', '%22')}")`;
}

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
  return (
    <div
      className={cn(
        'flex items-center justify-center overflow-hidden rounded-lg shadow-sm',
        loading || logoUrl ? 'bg-transparent' : 'bg-primary text-white',
        className,
      )}
    >
      {logoUrl ? (
        <span
          aria-label={`${platformName} Logo`}
          className="h-full w-full bg-contain bg-center bg-no-repeat"
          style={{ backgroundImage: logoBackgroundImage(logoUrl) }}
        />
      ) : loading ? (
        <span aria-hidden="true" className="h-full w-full" />
      ) : (
        <Waypoints className={cn('h-4 w-4', iconClassName)} />
      )}
    </div>
  );
}
