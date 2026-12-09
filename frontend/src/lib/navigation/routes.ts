/** Locale-less application paths. The router implementation adds the locale prefix. */
const q = (params?: Record<string, string | undefined>) => {
  if (!params) return '';
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][];
  if (entries.length === 0) return '';
  return '?' + new URLSearchParams(entries).toString();
};

export const routes = {
  landing: () => '/',
  onboarding: () => '/app/onboarding',
  home: () => '/app',
  airports: (query?: string) => `/app/airports${q({ q: query })}`,
  airport: (iata: string) => `/app/airports/${encodeURIComponent(iata)}`,
  map: (iata: string, params?: { from?: string; to?: string; floor?: string; terminal?: string }) =>
    `/app/map/${encodeURIComponent(iata)}${q(params)}`,
  flights: () => '/app/flights',
  favorites: () => '/app/favorites',
  settings: () => '/app/settings',
  help: () => '/help',
  privacy: () => '/privacy',
  terms: () => '/terms',
  admin: {
    root: () => '/admin',
    login: () => '/admin/login',
    airports: () => '/admin/airports',
    airport: (id: string) => `/admin/airports/${encodeURIComponent(id)}`,
    /** `candidates`: an import id whose converter candidates the editor loads (IMDF imports). */
    editor: (id?: string, params?: { candidates?: string }) => (id ? `/admin/editor/${encodeURIComponent(id)}${q(params)}` : '/admin/editor'),
    imports: () => '/admin/imports',
    sources: () => '/admin/sources',
    validation: (id?: string) => `/admin/validation${q({ airport: id })}`,
    versions: (id?: string) => `/admin/versions${q({ airport: id })}`,
    research: () => '/admin/research',
    community: () => '/admin/community',
    flights: () => '/admin/flights',
    analytics: () => '/admin/analytics',
    partners: () => '/admin/partners',
    users: () => '/admin/users',
  },
} as const;

/** Match a locale-less pathname against a pattern such as `/app/map/:iata`. */
export function matchPath(pattern: string, pathname: string): Record<string, string> | null {
  const p = pattern.split('/').filter(Boolean);
  const s = pathname.split('/').filter(Boolean);
  if (p.length !== s.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) params[p[i].slice(1)] = decodeURIComponent(s[i]);
    else if (p[i] !== s[i]) return null;
  }
  return params;
}
