'use client';

import { AdminProviderProvider, useAdmin } from '@/lib/admin/context';
import { matchPath } from '@/lib/navigation/routes';
import { NotFoundScreen } from '@/screens/StaticScreens';
import { AdminShell } from './AdminShell';
import { AdminAirportDetailScreen, AdminAirportsScreen } from './AirportsScreen';
import { AnalyticsScreen } from './AnalyticsScreen';
import { CommunityScreen } from './CommunityScreen';
import { EditorScreen } from './EditorScreen';
import { FlightsAdminScreen } from './FlightsAdminScreen';
import { ImportsScreen } from './ImportsScreen';
import { LoginScreen } from './LoginScreen';
import { OverviewScreen } from './OverviewScreen';
import { PartnersScreen } from './PartnersScreen';
import { ResearchScreen } from './ResearchScreen';
import { Loading } from './shared';
import { SourcesScreen } from './SourcesScreen';
import { UsersScreen } from './UsersScreen';
import { ValidationScreen } from './ValidationScreen';
import { VersionsScreen } from './VersionsScreen';

function AdminRoutes({ pathname }: { pathname: string }) {
  const { user, ready } = useAdmin();
  const path = pathname.replace(/\/+$/, '') || '/admin';
  if (!ready) {
    return (
      <AdminShell>
        <Loading />
      </AdminShell>
    );
  }
  if (!user) return <LoginScreen />;
  let m: Record<string, string> | null;
  if (path === '/admin' || path === '/admin/login') return <OverviewScreen />;
  if (path === '/admin/airports') return <AdminAirportsScreen />;
  if ((m = matchPath('/admin/airports/:id', path))) return <AdminAirportDetailScreen key={m.id} airportId={m.id} />;
  if (path === '/admin/editor') return <EditorScreen airportId={null} />;
  if ((m = matchPath('/admin/editor/:id', path))) return <EditorScreen key={m.id} airportId={m.id} />;
  if (path === '/admin/imports') return <ImportsScreen />;
  if (path === '/admin/sources') return <SourcesScreen />;
  if (path === '/admin/validation') return <ValidationScreen />;
  if (path === '/admin/versions') return <VersionsScreen />;
  if (path === '/admin/research') return <ResearchScreen />;
  if (path === '/admin/community') return <CommunityScreen />;
  if (path === '/admin/flights') return <FlightsAdminScreen />;
  if (path === '/admin/analytics') return <AnalyticsScreen />;
  if (path === '/admin/partners') return <PartnersScreen />;
  if (path === '/admin/users') return <UsersScreen />;
  return <NotFoundScreen />;
}

/**
 * Administration dashboard. Runs against the FastAPI backend when `apiBase` is set, otherwise against
 * the in-browser demo provider (used by the standalone preview).
 */
export function AdminApp({ pathname, apiBase }: { pathname: string; apiBase?: string }) {
  return (
    <AdminProviderProvider apiBase={apiBase}>
      <AdminRoutes pathname={pathname} />
    </AdminProviderProvider>
  );
}
