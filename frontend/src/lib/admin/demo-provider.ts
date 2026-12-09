import { analytics } from '@/lib/analytics';
import { airportMapSources, osmCoverageSurvey, registryAirports, registryExtras } from '@/lib/data/registry';
import { demoPackage } from '@/lib/data/static-provider';
import type { AirportRecord, MapPackage } from '@/lib/map-package/types';
import { readinessScore, validatePackage } from '@/lib/routing/validation';
import { mapSourcesFromEntry, osmSurveyFromEntry } from './api-mapping';
import { clonePackage, emptyPackage, importFeatures, newId } from './draft';
import {
  AdminError,
  type AdminProvider,
  type AdminSource,
  type AdminUser,
  type AdminValidationReport,
  type AuditEntry,
  type CommunityReport,
  type ImportRecord,
  type MapVersionRow,
  type Partner,
  type ResearchRow,
  type Role,
} from './types';

export const DEMO_ADMIN_EMAIL = 'admin@aeronav.demo';
export const DEMO_ADMIN_PASSWORD = 'aeronav-demo';

interface State {
  user: AdminUser | null;
  password: string;
  users: AdminUser[];
  airports: AirportRecord[];
  drafts: Map<string, MapPackage>;
  published: Map<string, MapPackage>;
  versions: MapVersionRow[];
  sources: AdminSource[];
  imports: ImportRecord[];
  research: Map<string, ResearchRow>;
  reports: CommunityReport[];
  partners: Partner[];
  audit: AuditEntry[];
}

function researchFor(a: AirportRecord): ResearchRow {
  const extra = registryExtras[a.iata];
  const survey = a.fictional ? null : osmSurveyFromEntry(osmCoverageSurvey[a.iata]);
  const sources = a.fictional ? null : mapSourcesFromEntry(airportMapSources[a.iata]);
  const verifiedAt = extra?.verification?.verifiedAt ?? a.lastVerifiedAt;
  const fresh = verifiedAt ? Date.now() - Date.parse(verifiedAt) < 365 * 24 * 3600 * 1000 : false;
  return {
    airportId: a.id,
    iata: a.iata,
    name: a.name,
    country: a.country,
    countryCode: a.countryCode,
    size: a.size ?? null,
    // The catalogue proves that a map is published, not what it may be used for: only this fact is derived.
    publicMap: sources && sources.officialMaps.length > 0 ? 'yes' : null,
    osmIndoor: survey?.suggestedCoverage ?? null,
    osmSurvey: survey,
    mapSources: sources,
    mappedGates: a.navigationAvailable ? null : null,
    mappedFacilities: null,
    floorPlans: null,
    licensing: null,
    routingReadiness: a.navigationAvailable ? 'ready' : null,
    freshness: verifiedAt,
    effort: null,
    publicationStatus: a.mappingStatus,
    // Registry-only airports have no indoor data: the score reflects only verified basic information.
    readinessScore: a.navigationAvailable ? null : fresh ? 5 : 0,
    priority: null,
    notes: null,
  };
}

function initial(): State {
  const pkg = clonePackage(demoPackage);
  const now = new Date().toISOString();
  const admin: AdminUser = { id: 'u_demo_admin', email: DEMO_ADMIN_EMAIL, role: 'super_admin', createdAt: now };
  const sources: AdminSource[] = pkg.version.sources.map((s) => ({ ...s, approvalStatus: 'approved', completeness: 100, accuracy: 100, approvedBy: admin.email, approvedAt: now }));
  sources.push({
    id: 'src_osm',
    name: 'OpenStreetMap',
    url: 'https://www.openstreetmap.org',
    license: 'ODbL-1.0',
    commercialUse: true,
    redistribution: true,
    modification: true,
    attributionRequired: true,
    attributionText: '© OpenStreetMap contributors',
    acquiredAt: null,
    verifiedAt: null,
    coverage: 'global (indoor coverage varies)',
    notes: 'Share-alike applies to derived databases. Register per-airport extracts before import.',
    approvalStatus: 'pending',
    completeness: null,
    accuracy: null,
  });
  const airports = [pkg.airport, ...registryAirports];
  const research = new Map(airports.map((a) => [a.id, researchFor(a)]));
  const score = readinessScore(pkg, true);
  const dmoVersion: MapVersionRow = { ...pkg.version, airportId: pkg.airport.id, createdAt: pkg.version.publishedAt ?? now, readinessScore: score.total };
  return {
    user: null,
    password: DEMO_ADMIN_PASSWORD,
    users: [admin, { id: 'u_demo_gis', email: 'gis@aeronav.demo', role: 'gis_admin', createdAt: now }, { id: 'u_demo_reviewer', email: 'reviewer@aeronav.demo', role: 'data_reviewer', createdAt: now }],
    airports,
    drafts: new Map(),
    published: new Map([[pkg.airport.id, pkg]]),
    versions: [dmoVersion],
    sources,
    imports: [],
    research,
    reports: [],
    partners: [],
    audit: [],
  };
}

function bump(version: string): string {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!m) return `${version}.1`;
  return `${m[1]}.${Number(m[2]) + 1}.0`;
}

/**
 * In-memory administration backend for the standalone preview. Everything is kept in the browser
 * tab (a visible "demo mode" banner says so) and seeded from the bundled demo dataset.
 */
export function createDemoAdminProvider(): AdminProvider {
  const s = initial();
  const log = (action: string, target: string, details?: string) => s.audit.unshift({ id: newId('audit'), at: new Date().toISOString(), actor: s.user?.email ?? 'anonymous', action, target, details: details ?? null });
  const requireAuth = (roles?: Role[]) => {
    if (!s.user) throw new AdminError('unauthorized', 'Login required', 401);
    if (roles && !roles.includes(s.user.role)) throw new AdminError('unauthorized', 'Insufficient role', 403);
  };
  const draftOf = (airportId: string): MapPackage => {
    let d = s.drafts.get(airportId);
    if (!d) {
      const pub = s.published.get(airportId);
      const airport = s.airports.find((a) => a.id === airportId);
      if (!airport) throw new AdminError('notFound', 'Airport not found', 404);
      d = pub ? { ...clonePackage(pub), version: { ...pub.version, id: newId('ver'), version: bump(pub.version.version), status: 'draft', publishedAt: null } } : emptyPackage(airport);
      s.drafts.set(airportId, d);
    }
    return d;
  };
  const sourceApproved = (id: string) => s.sources.find((x) => x.id === id)?.approvalStatus === 'approved';
  const buildReport = (airportId: string, pkg: MapPackage): AdminValidationReport => {
    const report = validatePackage(pkg, (src) => s.sources.find((x) => x.id === src.id)?.approvalStatus === 'approved');
    const unapproved = pkg.version.sources.filter((src) => !sourceApproved(src.id)).map((src) => src.id);
    const licenceBlocked = unapproved.length > 0 || pkg.version.sources.length === 0;
    return { ...report, readinessScore: readinessScore(pkg, !licenceBlocked), licenceBlocked, unapprovedSources: unapproved, versionId: pkg.version.id };
  };

  return {
    mode: 'demo',
    async login(email, password) {
      const user = s.users.find((u) => u.email.toLowerCase() === email.trim().toLowerCase());
      if (!user || password !== s.password) throw new AdminError('unauthorized', 'Invalid credentials', 401);
      s.user = user;
      log('auth.login', user.email);
      return user;
    },
    async logout() {
      log('auth.logout', s.user?.email ?? '');
      s.user = null;
    },
    async me() {
      return s.user;
    },
    async changePassword(currentPassword, newPassword) {
      requireAuth();
      if (currentPassword !== s.password) throw new AdminError('invalidPassword', 'The current password is incorrect.', 400);
      if (newPassword.length < 10) throw new AdminError('invalidRequest', 'The new password is too short.', 422);
      s.password = newPassword;
      log('auth.password_change', s.user!.email);
    },
    async listAirports() {
      return s.airports;
    },
    async getAirport(id) {
      return s.airports.find((a) => a.id === id || a.iata === id.toUpperCase()) ?? null;
    },
    async saveAirport(record) {
      requireAuth(['super_admin', 'gis_admin']);
      const idx = s.airports.findIndex((a) => a.id === record.id);
      const next = { ...record, iata: record.iata.toUpperCase(), id: record.id || record.iata.toLowerCase() };
      if (idx >= 0) s.airports[idx] = next;
      else s.airports.push(next);
      if (!s.research.has(next.id)) s.research.set(next.id, researchFor(next));
      log(idx >= 0 ? 'airport.update' : 'airport.create', next.iata);
      return next;
    },
    async getDraft(airportId) {
      requireAuth();
      return s.drafts.get(airportId) ?? s.published.get(airportId) ?? null;
    },
    async createDraft(airportId) {
      requireAuth(['super_admin', 'gis_admin']);
      return draftOf(airportId);
    },
    async generateGraph() {
      requireAuth(['super_admin', 'gis_admin']);
      throw new AdminError('notAvailable', 'Graph generation runs on the backend and is not available in demo mode', 501);
    },
    async saveDraft(airportId, pkg) {
      requireAuth(['super_admin', 'gis_admin']);
      const next = { ...pkg, version: { ...pkg.version, status: 'draft' as const, publishedAt: null } };
      s.drafts.set(airportId, next);
      log('draft.save', airportId, `${pkg.nodes.length} nodes, ${pkg.edges.length} edges, ${pkg.features.features.length} features`);
      return next;
    },
    async listSources() {
      return s.sources;
    },
    async saveSource(source) {
      requireAuth(['super_admin', 'gis_admin', 'data_reviewer']);
      const idx = s.sources.findIndex((x) => x.id === source.id);
      const next: AdminSource = { ...source, id: source.id || newId('src'), approvedBy: source.approvalStatus === 'approved' ? s.user!.email : null, approvedAt: source.approvalStatus === 'approved' ? new Date().toISOString() : null };
      if (idx >= 0) s.sources[idx] = next;
      else s.sources.push(next);
      log(idx >= 0 ? 'source.update' : 'source.create', next.name, `approval=${next.approvalStatus}`);
      return next;
    },
    async importGeoJSON(req) {
      requireAuth(['super_admin', 'gis_admin']);
      const source = s.sources.find((x) => x.id === req.sourceId);
      if (!source || source.approvalStatus !== 'approved') throw new AdminError('licenceBlocked', 'An approved source is required before importing', 409);
      const draft = draftOf(req.airportId);
      const result = importFeatures(draft, req.geojson, { floorProperty: req.floorProperty, kindProperty: req.kindProperty, mode: req.mode, terminalId: req.terminalId, sourceId: source.id });
      const sources = draft.version.sources.some((x) => x.id === source.id) ? draft.version.sources : [...draft.version.sources, source];
      s.drafts.set(req.airportId, { ...result.pkg, version: { ...draft.version, sources } });
      const record: ImportRecord = { importId: newId('imp'), airportId: req.airportId, sourceId: source.id, sourceRef: source.id, fileName: req.fileName, createdAt: new Date().toISOString(), status: 'completed', format: 'geojson', featuresImported: result.imported, featuresSkipped: result.skipped, zonesImported: result.zonesImported, warnings: result.warnings, floorsCreated: result.floorsCreated, draftVersionId: draft.version.id };
      s.imports.unshift(record);
      log('import.geojson', req.airportId, `${result.imported} imported, ${result.skipped} skipped`);
      return record;
    },
    async previewArchive() {
      requireAuth(['super_admin', 'gis_admin']);
      throw new AdminError('notAvailable', 'IMDF archives are converted on the backend and cannot be imported in demo mode', 501);
    },
    async importArchive() {
      requireAuth(['super_admin', 'gis_admin']);
      throw new AdminError('notAvailable', 'IMDF archives are converted on the backend and cannot be imported in demo mode', 501);
    },
    async importCandidates(importId) {
      requireAuth(['super_admin', 'gis_admin']);
      const record = s.imports.find((i) => i.importId === importId);
      if (!record) throw new AdminError('notFound', 'Import not found', 404);
      return record.candidates ?? { type: 'FeatureCollection', features: [] };
    },
    async listImports() {
      return s.imports;
    },
    async validate(airportId) {
      requireAuth();
      const pkg = s.drafts.get(airportId) ?? s.published.get(airportId);
      if (!pkg) throw new AdminError('notFound', 'No draft for this airport', 404);
      const r = buildReport(airportId, pkg);
      log('map.validate', airportId, `${r.errors.length} errors, ${r.warnings.length} warnings, score ${r.readinessScore.total}`);
      return r;
    },
    async listVersions(airportId) {
      const draft = s.drafts.get(airportId);
      const rows = s.versions.filter((v) => v.airportId === airportId);
      return draft ? [{ ...draft.version, airportId, createdAt: new Date().toISOString(), readinessScore: buildReport(airportId, draft).readinessScore.total }, ...rows] : rows;
    },
    async publish(airportId, version, changelog) {
      requireAuth(['super_admin', 'gis_admin']);
      const draft = s.drafts.get(airportId);
      if (!draft) throw new AdminError('notFound', 'Nothing to publish: no draft', 404);
      const report = buildReport(airportId, draft);
      if (report.licenceBlocked) throw new AdminError('licenceBlocked', 'A data source has an unresolved licence', 409);
      if (!report.passed) throw new AdminError('validationFailed', `${report.errors.length} validation errors`, 409);
      if (s.versions.some((v) => v.airportId === airportId && v.version === version)) throw new AdminError('conflict', 'Version already exists', 409);
      for (const v of s.versions) if (v.airportId === airportId && v.status === 'published') v.status = 'archived';
      const now = new Date().toISOString();
      const published: MapPackage = { ...draft, airport: { ...draft.airport, navigationAvailable: true, mappingStatus: 'fully_mapped_verified', mapVersion: version, lastVerifiedAt: now }, version: { ...draft.version, id: newId('ver'), version, status: 'published', publishedAt: now, changelog } };
      s.published.set(airportId, published);
      s.drafts.delete(airportId);
      const idx = s.airports.findIndex((a) => a.id === airportId);
      if (idx >= 0) s.airports[idx] = published.airport;
      const row: MapVersionRow = { ...published.version, airportId, createdAt: now, readinessScore: report.readinessScore.total };
      s.versions.unshift(row);
      log('map.publish', airportId, version);
      return row;
    },
    async rollback(airportId, versionId) {
      requireAuth(['super_admin']);
      const target = s.versions.find((v) => v.airportId === airportId && v.id === versionId);
      if (!target) throw new AdminError('notFound', 'Version not found', 404);
      for (const v of s.versions) if (v.airportId === airportId && v.status === 'published') v.status = 'rolled_back';
      target.status = 'published';
      log('map.rollback', airportId, target.version);
      return target;
    },
    async listResearch() {
      return [...s.research.values()];
    },
    async saveResearch(row) {
      requireAuth(['super_admin', 'gis_admin', 'data_reviewer']);
      s.research.set(row.airportId, row);
      log('research.update', row.iata);
      return row;
    },
    async listReports() {
      return s.reports;
    },
    async moderateReport(id, status, notes) {
      requireAuth(['super_admin', 'gis_admin', 'data_reviewer']);
      const r = s.reports.find((x) => x.id === id);
      if (!r) throw new AdminError('notFound', 'Report not found', 404);
      r.status = status;
      r.notes = notes ?? r.notes;
      log('community.moderate', id, status);
      return r;
    },
    async submitReport(report) {
      const r: CommunityReport = { ...report, id: newId('rep'), status: 'queued', createdAt: new Date().toISOString() };
      s.reports.unshift(r);
      return r;
    },
    async analytics() {
      const snap = analytics.snapshot();
      return { dataMode: 'demo', ...snap };
    },
    async listUsers() {
      requireAuth(['super_admin']);
      return s.users;
    },
    async setRole(id, role) {
      requireAuth(['super_admin']);
      const u = s.users.find((x) => x.id === id);
      if (!u) throw new AdminError('notFound', 'User not found', 404);
      if (u.id === s.user!.id) throw new AdminError('conflict', 'You cannot change your own role', 409);
      u.role = role;
      log('user.role', u.email, role);
      return u;
    },
    async inviteUser(email, role) {
      requireAuth(['super_admin']);
      const u: AdminUser = { id: newId('u'), email, role, createdAt: new Date().toISOString() };
      s.users.push(u);
      log('user.invite', email, role);
      return u;
    },
    async listPartners() {
      return s.partners;
    },
    async addPartner(p) {
      requireAuth(['super_admin']);
      const partner = { ...p, id: newId('partner') };
      s.partners.push(partner);
      log('partner.create', partner.name);
      return partner;
    },
    async listAudit() {
      requireAuth(['super_admin']);
      return s.audit;
    },
  };
}
