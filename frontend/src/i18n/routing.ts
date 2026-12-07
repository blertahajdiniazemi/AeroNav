import { defineRouting } from 'next-intl/routing';

export const locales = ['en', 'sq', 'de'] as const;
export type AppLocale = (typeof locales)[number];
export const defaultLocale: AppLocale = 'en';

export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: 'always',
  localeDetection: true,
  localeCookie: { name: 'aeronav_locale', maxAge: 60 * 60 * 24 * 365 },
});

export function isLocale(value: string | undefined | null): value is AppLocale {
  return !!value && (locales as readonly string[]).includes(value);
}
