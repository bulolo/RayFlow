import { NextResponse, type NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  return NextResponse.rewrite(new URL('/', request.url));
}

export const config = {
  matcher: ['/dashboard', '/flink/:path*', '/fluss', '/paimon', '/clusters', '/projects', '/settings'],
};
