import type { AirportRecord, MapPackage } from '@/lib/map-package/types';
import { safeStorage } from '@/lib/state/storage';
import { AdminError, type AdminProvider, type AdminUser, type ImportRecord } from './types';

const TOKEN_KEY = 'aeronav.admin.token';

/** Backend-backed administration provider (see docs/api.md, section "Admin"). */
export function createApiAdminProvider(baseUrl: string): AdminProvider {
  const base = baseUrl.replace(/\/$/, '') + '/api/v1';
  const storage = safeStorage('session');
  const stored = storage.getItem(TOKEN_KEY);
  let token: string | null = typeof stored === 'string' ? stored : null;

  async function call<T>(path: string, init?: RequestInit & { form?: FormData }): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json', ...((init?.headers as Record<string, string>) ?? {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    let body = init?.body;
    if (init?.form) body = init.form;
    else if (body && typeof body !== 'string') {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(body);
    } else if (typeof body === 'string') headers['Content-Type'] = 'application/json';
    const res = await fetch(`${base}${path}`, { ...init, headers, body: body as BodyInit | undefined });
    if (res.status === 204) return undefined as T;
    const json = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    if (!res.ok) throw new AdminError(json?.error?.code ?? 'generic', json?.error?.message ?? res.statusText, res.status);
    return json as T;
  }

  return {
    mode: 'api',
    async login(email, password) {
      const r = await call<{ accessToken: string; user: AdminUser }>('/auth/login', { method: 'POST', body: { email, password } as unknown as BodyInit });
      token = r.accessToken;
      storage.setItem(TOKEN_KEY, token);
      return r.user;
    },
    async logout() {
      token = null;
      storage.removeItem(TOKEN_KEY);
    },
    async me() {
      if (!token) return null;
      try {
        return await call<AdminUser>('/auth/me');
      } catch {
        return null;
      }
    },
    listAirports: () => call<AirportRecord[]>('/admin/airports'),
    getAirport: (id) => call<AirportRecord>(`/admin/airports/${encodeURIComponent(id)}`).catch(() => null),
    saveAirport: (record) => (record.id ? call<AirportRecord>(`/admin/airports/${encodeURIComponent(record.id)}`, { method: 'PUT', body: record as unknown as BodyInit }) : call<AirportRecord>('/admin/airports', { method: 'POST', body: record as unknown as BodyInit })),
    getDraft: (id) => call<MapPackage>(`/admin/airports/${encodeURIComponent(id)}/draft`).catch((e: AdminError) => (e.status === 404 ? null : Promise.reject(e))),
    createDraft: (id) => call<MapPackage>(`/admin/airports/${encodeURIComponent(id)}/draft`),
    saveDraft: (id, pkg) => call<MapPackage>(`/admin/airports/${encodeURIComponent(id)}/draft`, { method: 'PUT', body: pkg as unknown as BodyInit }),
    listSources: () => call('/admin/sources'),
    saveSource: (source) => (source.id && !source.id.startsWith('new_') ? call(`/admin/sources/${encodeURIComponent(source.id)}`, { method: 'PUT', body: source as unknown as BodyInit }) : call('/admin/sources', { method: 'POST', body: { ...source, id: undefined } as unknown as BodyInit })),
    async importGeoJSON(req) {
      const form = new FormData();
      form.append('file', new Blob([JSON.stringify(req.geojson)], { type: 'application/geo+json' }), req.fileName || 'import.geojson');
      form.append('airportId', req.airportId);
      form.append('sourceId', req.sourceId);
      form.append('floorProperty', req.floorProperty);
      form.append('kindProperty', req.kindProperty);
      form.append('mode', req.mode);
      if (req.terminalId) form.append('terminalId', req.terminalId);
      return call('/admin/maps/import', { method: 'POST', form });
    },
    listImports: () => call<ImportRecord[]>('/admin/maps/imports').catch(() => [] as ImportRecord[]),
    validate: (airportId) => call('/admin/maps/validate', { method: 'POST', body: { airportId } as unknown as BodyInit }),
    listVersions: (airportId) => call(`/admin/maps/versions?airportId=${encodeURIComponent(airportId)}`),
    publish: (airportId, version, changelog) => call('/admin/maps/publish', { method: 'POST', body: { airportId, version, changelog } as unknown as BodyInit }),
    rollback: (airportId, versionId) => call('/admin/maps/rollback', { method: 'POST', body: { airportId, versionId } as unknown as BodyInit }),
    listResearch: () => call('/admin/research'),
    saveResearch: (row) => call(`/admin/research/${encodeURIComponent(row.airportId)}`, { method: 'PUT', body: row as unknown as BodyInit }),
    listReports: () => call('/admin/community/reports'),
    moderateReport: (id, status, notes) => call(`/admin/community/reports/${encodeURIComponent(id)}`, { method: 'PUT', body: { status, notes } as unknown as BodyInit }),
    submitReport: (report) => call('/community/report', { method: 'POST', body: report as unknown as BodyInit }),
    analytics: () => call('/admin/analytics/summary'),
    listUsers: () => call('/admin/users'),
    setRole: (id, role) => call(`/admin/users/${encodeURIComponent(id)}/role`, { method: 'PUT', body: { role } as unknown as BodyInit }),
    inviteUser: (email, role) => call('/admin/users', { method: 'POST', body: { email, role } as unknown as BodyInit }),
    listPartners: async () => [...(await call<[]>('/admin/partners/airport')), ...(await call<[]>('/admin/partners/commercial'))],
    addPartner: (p) => call(`/admin/partners/${p.type}`, { method: 'POST', body: p as unknown as BodyInit }),
    listAudit: () => call('/admin/audit'),
  };
}
