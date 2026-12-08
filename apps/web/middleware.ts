import createMiddleware from 'next-intl/middleware';
import type { NextFetchEvent, NextRequest } from 'next/server';
import { routing } from './i18n/routing';
import { recordVisit } from './lib/visitors';

const intl = createMiddleware(routing);

export default function middleware(request: NextRequest, event: NextFetchEvent) {
  // Unique visitor counter (lib/visitors.ts): runs after the page is sent.
  event.waitUntil(recordVisit(request.method, request.headers));
  return intl(request);
}

export const config = {
  // Everything except the API, Next's own assets and anything with a file
  // extension - /brand/logo.png must not be rewritten to /en/brand/logo.png.
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)'],
};
