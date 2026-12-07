import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { MapScreen } from '@/screens/MapScreen';

type Params = Promise<{ locale: string; iata: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, iata } = await params;
  const t = await getTranslations({ locale });
  return { title: `${iata.toUpperCase()} · ${t('map.title')}` };
}

export default async function Page({ params }: { params: Params }) {
  const { locale, iata } = await params;
  setRequestLocale(locale);
  return <MapScreen key={iata} iata={iata.toUpperCase()} />;
}
