import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AirportDetailScreen } from '@/screens/AirportDetailScreen';

type Params = Promise<{ locale: string; iata: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, iata } = await params;
  const t = await getTranslations({ locale });
  return { title: `${iata.toUpperCase()} · ${t('airports.title')}` };
}

export default async function Page({ params }: { params: Params }) {
  const { locale, iata } = await params;
  setRequestLocale(locale);
  return <AirportDetailScreen iata={iata.toUpperCase()} />;
}
