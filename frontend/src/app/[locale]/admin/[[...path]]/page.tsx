import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AdminApp } from '@/screens/admin/AdminApp';

type Params = Promise<{ locale: string; path?: string[] }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('admin.title'), robots: { index: false } };
}

export default async function Page({ params }: { params: Params }) {
  const { locale, path } = await params;
  setRequestLocale(locale);
  return <AdminApp pathname={`/admin${path?.length ? `/${path.join('/')}` : ''}`} apiBase={process.env.NEXT_PUBLIC_API_BASE_URL ?? ''} />;
}
