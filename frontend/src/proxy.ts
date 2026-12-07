import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

/** Locale detection and prefixing for every page (Next.js 16 "proxy", formerly middleware). */
export default createMiddleware(routing);

export const config = {
  matcher: ['/((?!api|_next|_vercel|sw\\.js|manifest\\.webmanifest|fonts|icons|data|.*\\..*).*)'],
};
