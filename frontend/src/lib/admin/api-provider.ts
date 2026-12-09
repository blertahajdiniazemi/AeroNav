import type { AirportRecord, MapPackage } from '@/lib/map-package/types';
import { safeStorage } from '@/lib/state/storage';
import {
  airportToApi,
  analyticsFromApi,
  auditFromApi,
  partnerFromApi,
  partnerToApi,
  reportFromApi,
  researchFromApi,
  researchToApi,
  sourceFromApi,
  sourceToApi,
  type ApiAirportPartner,
  type ApiAnalyticsSummary,
  type ApiAuditRow,
  type ApiCommercialPartner,
  type ApiReport,
  type ApiResearchRow,
  type ApiSource,
} from './api-mapping';
import { AdminError, type AdminProvider, type AdminUser, type ArchiveImportRequest, type CommunityReport, type GenerateGraphResult, type ImportPreview, type ImportRecord, type ImportResult } from './types';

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
  const send = <T>(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown) => call<T>(path, { method, body: body as BodyInit | undefined });
  const airportPath = (id: string) => `/admin/airports/${encodeURIComponent(id)}`;
  const archiveForm = (req: ArchiveImportRequest, dryRun: boolean) => {
    const form = new FormData();
    form.append('file', req.file, req.fileName || 'import.zip');
    form.append('airportId', req.airportId);
    form.append('sourceId', req.sourceId);
    form.append('mode', req.mode);
    form.append('format', 'imdf');
    form.append('dryRun', dryRun ? 'true' : 'false');
    if (req.terminalId) form.append('terminalId', req.terminalId);
    return form;
  };

  return {
    mode: 'api',
    async login(email, password) {
      const r = await send<{ accessToken: string; user: AdminUser }>('/auth/login', 'POST', { email, password });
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
    changePassword: (currentPassword, newPassword) => send<void>('/auth/me/password', 'PUT', { currentPassword, newPassword }),
    listAirports: () => call<AirportRecord[]>('/admin/airports'),
    getAirport: (id) => call<AirportRecord>(airportPath(id)).catch(() => null),
    saveAirport: (record) => (record.id ? send<AirportRecord>(airportPath(record.id), 'PUT', airportToApi(record)) : send<AirportRecord>('/admin/airports', 'POST', airportToApi(record))),
    getDraft: (id) => call<MapPackage>(`${airportPath(id)}/draft`).catch((e: AdminError) => (e.status === 404 ? null : Promise.reject(e))),
    createDraft: (id) => call<MapPackage>(`${airportPath(id)}/draft`),
    saveDraft: (id, pkg) => send<MapPackage>(`${airportPath(id)}/draft`, 'PUT', pkg),
    generateGraph: (id, options) => send<GenerateGraphResult>('/admin/maps/generate-graph', 'POST', { airportId: id, floorIds: options.floorIds ?? null, candidates: options.candidates ?? null, replaceGenerated: options.replaceGenerated ?? true, sourceRef: options.sourceRef ?? null }),
    listSources: async () => (await call<ApiSource[]>('/admin/sources')).map(sourceFromApi),
    async saveSource(source) {
      const body = sourceToApi(source);
      if (source.id) return sourceFromApi(await send<ApiSource>(`/admin/sources/${encodeURIComponent(source.id)}`, 'PUT', body));
      // Creation never sets the approval state; a non-pending state is applied in a second, audited step.
      const created = await send<ApiSource>('/admin/sources', 'POST', body);
      if (source.approvalStatus && source.approvalStatus !== 'pending') return sourceFromApi(await send<ApiSource>(`/admin/sources/${encodeURIComponent(created.id)}`, 'PUT', body));
      return sourceFromApi(created);
    },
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
    previewArchive: (req) => call<ImportPreview>('/admin/maps/import', { method: 'POST', form: archiveForm(req, true) }),
    importArchive: (req) => call<ImportResult>('/admin/maps/import', { method: 'POST', form: archiveForm(req, false) }),
    importCandidates: (importId) => call<GeoJSON.FeatureCollection>(`/admin/maps/imports/${encodeURIComponent(importId)}/candidates`),
    listImports: () => call<ImportRecord[]>('/admin/maps/imports'),
    validate: (airportId) => send('/admin/maps/validate', 'POST', { airportId }),
    listVersions: (airportId) => call(`/admin/maps/versions?airportId=${encodeURIComponent(airportId)}`),
    publish: (airportId, version, changelog) => send('/admin/maps/publish', 'POST', { airportId, version, changelog }),
    rollback: (airportId, versionId) => send('/admin/maps/rollback', 'POST', { airportId, versionId }),
    async listResearch() {
      const [rows, airports] = await Promise.all([call<ApiResearchRow[]>('/admin/research'), call<AirportRecord[]>('/admin/airports').catch(() => [] as AirportRecord[])]);
      const byId = new Map(airports.map((a) => [a.id, a]));
      return rows.map((row) => researchFromApi(row, byId.get(row.airportId)));
    },
    saveResearch: async (row) => researchFromApi(await send<ApiResearchRow>(`/admin/research/${encodeURIComponent(row.airportId)}`, 'PUT', researchToApi(row)), { size: row.size }),
    listReports: async () => (await call<ApiReport[]>('/admin/community/reports')).map(reportFromApi),
    moderateReport: async (id, status, notes) => reportFromApi(await send<ApiReport>(`/admin/community/reports/${encodeURIComponent(id)}`, 'PUT', { status, notes: notes ?? null })),
    async submitReport(report) {
      const r = await send<{ id: string; status: string }>('/community/report', 'POST', report);
      return { ...report, id: r.id, status: r.status as CommunityReport['status'], createdAt: new Date().toISOString() };
    },
    analytics: async () => analyticsFromApi(await call<ApiAnalyticsSummary>('/admin/analytics/summary')),
    listUsers: () => call<AdminUser[]>('/admin/users'),
    setRole: (id, role) => send(`/admin/users/${encodeURIComponent(id)}/role`, 'PUT', { role }),
    inviteUser: (email, role) => send<AdminUser>('/admin/users', 'POST', { email, role }),
    async listPartners() {
      const [airport, commercial] = await Promise.all([call<ApiAirportPartner[]>('/admin/partners/airport'), call<ApiCommercialPartner[]>('/admin/partners/commercial')]);
      return [...airport.map((p) => partnerFromApi(p, 'airport')), ...commercial.map((p) => partnerFromApi(p, 'commercial'))];
    },
    async addPartner(partner) {
      const r = await send<{ id: string }>(`/admin/partners/${partner.type}`, 'POST', partnerToApi(partner));
      return { ...partner, id: r.id };
    },
    listAudit: async () => (await call<ApiAuditRow[]>('/admin/audit?limit=200')).map(auditFromApi),
  };
}
