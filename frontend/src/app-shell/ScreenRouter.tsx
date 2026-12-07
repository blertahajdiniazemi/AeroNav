'use client';

import { AirportDetailScreen } from '@/screens/AirportDetailScreen';
import { AirportSearchScreen } from '@/screens/AirportSearchScreen';
import { FavoritesScreen } from '@/screens/FavoritesScreen';
import { FlightsScreen } from '@/screens/FlightsScreen';
import { HomeScreen } from '@/screens/HomeScreen';
import { LandingScreen } from '@/screens/LandingScreen';
import { MapScreen } from '@/screens/MapScreen';
import { OnboardingScreen } from '@/screens/OnboardingScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { HelpScreen, LegalScreen, NotFoundScreen } from '@/screens/StaticScreens';
import { AdminApp } from '@/screens/admin/AdminApp';
import { matchPath } from '@/lib/navigation/routes';

/** Maps a locale-less pathname to a screen. Used by the embed; the Next.js app uses file-system routes. */
export function ScreenRouter({ pathname }: { pathname: string }) {
  const path = pathname.replace(/\/+$/, '') || '/';
  let m: Record<string, string> | null;
  if (path === '/') return <LandingScreen />;
  if (path === '/app') return <HomeScreen />;
  if (path === '/app/onboarding') return <OnboardingScreen />;
  if (path === '/app/airports') return <AirportSearchScreen />;
  if ((m = matchPath('/app/airports/:iata', path))) return <AirportDetailScreen iata={m.iata} />;
  if ((m = matchPath('/app/map/:iata', path))) return <MapScreen key={m.iata} iata={m.iata} />;
  if (path === '/app/flights') return <FlightsScreen />;
  if (path === '/app/favorites') return <FavoritesScreen />;
  if (path === '/app/settings') return <SettingsScreen />;
  if (path === '/help') return <HelpScreen />;
  if (path === '/privacy') return <LegalScreen kind="privacy" />;
  if (path === '/terms') return <LegalScreen kind="terms" />;
  if (path === '/admin' || path.startsWith('/admin/')) return <AdminApp pathname={path} />;
  return <NotFoundScreen />;
}
