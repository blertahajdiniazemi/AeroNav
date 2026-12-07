import type { Metadata, Viewport } from 'next';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { NextAppProviders } from '@/app-shell/NextAppProviders';
import { routing } from '@/i18n/routing';
import '../globals.css';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'landing.hero' });
  return {
    title: { default: 'AeroNav', template: '%s · AeroNav' },
    description: t('description'),
    applicationName: 'AeroNav',
    manifest: '/manifest.webmanifest',
    icons: { icon: '/icon.svg', apple: '/icons/icon-192.png' },
    appleWebApp: { capable: true, title: 'AeroNav', statusBarStyle: 'default' },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f3f6fa' },
    { media: '(prefers-color-scheme: dark)', color: '#0b1628' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return (
    <html lang={locale} suppressHydrationWarning>
      <body className="bg-bg text-fg antialiased">
        <NextIntlClientProvider>
          <NextAppProviders>{children}</NextAppProviders>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
