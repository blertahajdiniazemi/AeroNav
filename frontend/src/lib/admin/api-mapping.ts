/**
 * Pure mappers between the backend's wire shapes (docs/api.md, "Admin") and the admin UI types.
 * Kept free of fetch so they can be unit-tested; the API provider composes them.
 */
import type { AirportRecord } from '@/lib/map-package/types';
import type { AdminSource, AnalyticsSummary, AuditEntry, CommunityReport, MapSourceFormat, MapSourcesSummary, OsmSurveySummary, Partner, ReportStatus, ResearchRow } from './types';

/* ------------------------------------------------------------- wire shapes */

export interface ApiAuditRow {
  id: string;
  userId: string | null;
  userEmail?: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  details: Record<string, unknown> | string | null;
  createdAt: string;
}

export type ApiLicensingStatus = 'cleared' | 'pending' | 'blocked' | 'not_applicable' | 'unknown';
export type ApiRoutingReadiness = 'none' | 'preliminary' | 'validated' | 'unknown';

export interface ApiResearchRow {
  airportId: string;
  iata: string;
  name: string;
  country: string;
  countryCode: string;
  mappingStatus: string;
  publicMapAvailable: boolean | null;
  osmIndoorCoverage: 'none' | 'partial' | 'good' | 'unknown' | null;
  mappedGates: number | null;
  mappedFacilities: number | null;
  floorPlansAvailable: boolean | null;
  licensingStatus: ApiLicensingStatus | null;
  routingReadiness: ApiRoutingReadiness | null;
  dataFreshness: string | null;
  estimatedEffort: 'low' | 'medium' | 'high' | 'unknown' | null;
  publicationStatus: string | null;
  readinessScore: number | null;
  developmentPriority: number | null;
  notes: string | null;
  osmSurvey?: OsmSurveySummary | null;
  mapSources?: MapSourcesSummary | null;
}

export interface ApiResearchUpdate {
  publicMapAvailable: boolean | null;
  osmIndoorCoverage: 'none' | 'partial' | 'good' | null;
  mappedGates: number | null;
  mappedFacilities: number | null;
  floorPlansAvailable: boolean | null;
  licensingStatus: ApiLicensingStatus | null;
  routingReadiness: ApiRoutingReadiness | null;
  dataFreshness: string | null;
  estimatedEffort: 'low' | 'medium' | 'high' | null;
  developmentPriority: number | null;
  notes: string | null;
}

export interface ApiAnalyticsSummary {
  dataMode?: string;
  routes?: { computed?: number; byAirport?: Record<string, number>; byLocale?: Record<string, number> };
}

export interface ApiReport {
  id: string;
  airportId: string;
  iata?: string | null;
  type: string;
  description: string;
  targetType: string;
  targetId: string | null;
  locale: string;
  status: string;
  createdAt: string;
  reviews?: { decision: string; notes: string | null; createdAt: string }[];
}

export interface ApiAirportPartner {
  id: string;
  airportId: string;
  organisation: string;
  contactEmail: string | null;
  status: string;
  notes?: string | null;
}

export interface ApiCommercialPartner {
  id: string;
  organisation: string;
  contactEmail: string | null;
  status: string;
  notes?: string | null;
}

/** The backend stores accuracy as free text and knows no `approvedBy` e-mail on the row. */
export type ApiSource = Omit<AdminSource, 'accuracy' | 'approvedBy'> & { ref: string; accuracy: string | null; approvedBy?: string | null };

/* ------------------------------------------------------------- audit */

export function formatAuditDetails(details: unknown): string | null {
  if (details == null) return null;
  if (typeof details === 'string') return details || null;
  if (typeof details !== 'object') return String(details);
  const entries = Object.entries(details as Record<string, unknown>);
  if (entries.length === 0) return null;
  return entries.map(([k, v]) => `${k}=${v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(', ');
}

export function auditFromApi(row: ApiAuditRow): AuditEntry {
  return {
    id: row.id,
    at: row.createdAt,
    actor: row.userEmail ?? row.userId ?? '',
    action: row.action,
    target: [row.targetType, row.targetId].filter(Boolean).join(' '),
    details: formatAuditDetails(row.details),
  };
}

/* ------------------------------------------------------------- research */

const LICENSING_FROM_API: Record<ApiLicensingStatus, ResearchRow['licensing']> = { cleared: 'open', blocked: 'restricted', pending: 'unknown', unknown: 'unknown', not_applicable: null };
const LICENSING_TO_API: Record<NonNullable<ResearchRow['licensing']>, ApiLicensingStatus> = { open: 'cleared', restricted: 'blocked', unknown: 'unknown' };
const ROUTING_FROM_API: Record<ApiRoutingReadiness, ResearchRow['routingReadiness']> = { none: 'none', preliminary: 'partial', validated: 'ready', unknown: null };
const ROUTING_TO_API: Record<NonNullable<ResearchRow['routingReadiness']>, ApiRoutingReadiness> = { none: 'none', partial: 'preliminary', ready: 'validated' };

/** Backend priority is 1 (highest) to 5 (lowest); the UI uses three buckets. */
export function priorityFromApi(priority: number | null | undefined): ResearchRow['priority'] {
  if (priority == null) return null;
  return priority <= 2 ? 'high' : priority === 3 ? 'medium' : 'low';
}

export function priorityToApi(priority: ResearchRow['priority']): number | null {
  return priority === 'high' ? 1 : priority === 'medium' ? 3 : priority === 'low' ? 5 : null;
}

export function researchFromApi(row: ApiResearchRow, airport?: { size?: string | null } | null): ResearchRow {
  return {
    airportId: row.airportId,
    iata: row.iata,
    name: row.name,
    country: row.country,
    countryCode: row.countryCode,
    size: airport?.size ?? null,
    publicMap: row.publicMapAvailable == null ? null : row.publicMapAvailable ? 'yes' : 'no',
    osmIndoor: row.osmIndoorCoverage && row.osmIndoorCoverage !== 'unknown' ? row.osmIndoorCoverage : null,
    mappedGates: row.mappedGates ?? null,
    mappedFacilities: row.mappedFacilities ?? null,
    floorPlans: row.floorPlansAvailable == null ? null : row.floorPlansAvailable ? 'available' : 'unavailable',
    licensing: row.licensingStatus ? (LICENSING_FROM_API[row.licensingStatus] ?? null) : null,
    routingReadiness: row.routingReadiness ? (ROUTING_FROM_API[row.routingReadiness] ?? null) : null,
    freshness: row.dataFreshness ?? null,
    effort: row.estimatedEffort && row.estimatedEffort !== 'unknown' ? row.estimatedEffort : null,
    // The dashboard's "Publication" column is the registry mapping status; the backend's own
    // `publicationStatus` (draft/published) describes map versions and has no badge of its own.
    publicationStatus: row.mappingStatus as ResearchRow['publicationStatus'],
    readinessScore: row.readinessScore ?? null,
    priority: priorityFromApi(row.developmentPriority),
    notes: row.notes ?? null,
    osmSurvey: row.osmSurvey ?? null,
    mapSources: row.mapSources ?? null,
  };
}

export function researchToApi(row: ResearchRow): ApiResearchUpdate {
  return {
    publicMapAvailable: row.publicMap == null ? null : row.publicMap === 'yes',
    osmIndoorCoverage: row.osmIndoor ?? null,
    mappedGates: row.mappedGates ?? null,
    mappedFacilities: row.mappedFacilities ?? null,
    floorPlansAvailable: row.floorPlans == null ? null : row.floorPlans === 'available',
    licensingStatus: row.licensing ? LICENSING_TO_API[row.licensing] : null,
    routingReadiness: row.routingReadiness ? ROUTING_TO_API[row.routingReadiness] : null,
    dataFreshness: row.freshness?.trim() || null,
    estimatedEffort: row.effort ?? null,
    developmentPriority: priorityToApi(row.priority),
    notes: row.notes?.trim() || null,
  };
}

/* ------------------------------------------------------------- analytics */

/** The backend only records anonymous route events; searches, downloads and categories are not tracked server-side. */
export function analyticsFromApi(summary: ApiAnalyticsSummary): AnalyticsSummary {
  const languages: Record<string, number> = {};
  for (const [locale, count] of Object.entries(summary.routes?.byLocale ?? {})) if (locale && locale !== 'unknown') languages[locale] = count;
  return { dataMode: 'live', searches: null, routes: summary.routes?.computed ?? 0, downloads: null, languages, categories: null };
}

/* ------------------------------------------------------------- community */

export function reportFromApi(report: ApiReport): CommunityReport {
  const lastReview = report.reviews?.length ? report.reviews[report.reviews.length - 1] : undefined;
  return {
    id: report.id,
    iata: report.iata ?? report.airportId.toUpperCase(),
    type: report.type,
    description: report.description,
    targetType: report.targetType as CommunityReport['targetType'],
    targetId: report.targetId ?? null,
    locale: report.locale as CommunityReport['locale'],
    status: report.status as ReportStatus,
    createdAt: report.createdAt,
    notes: lastReview?.notes ?? null,
  };
}

/* ------------------------------------------------------------- partners */

const PARTNER_STATUS_FROM_API: Record<string, Partner['status']> = { prospect: 'prospect', negotiating: 'prospect', active: 'active', ended: 'inactive', inactive: 'inactive' };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function partnerFromApi(row: ApiAirportPartner | ApiCommercialPartner, type: Partner['type']): Partner {
  return {
    id: row.id,
    type,
    name: row.organisation,
    contact: row.contactEmail ?? (row.notes?.trim() || null),
    status: PARTNER_STATUS_FROM_API[row.status] ?? 'prospect',
    sponsoredListings: 0,
    airportId: 'airportId' in row ? row.airportId : null,
  };
}

/** The backend keeps an e-mail contact; any other contact text is kept in `notes`. */
export function partnerToApi(partner: Omit<Partner, 'id'>): Record<string, unknown> {
  const contact = partner.contact?.trim() || null;
  const isEmail = !!contact && EMAIL.test(contact);
  return {
    ...(partner.type === 'airport' ? { airportId: partner.airportId ?? '' } : {}),
    organisation: partner.name.trim(),
    contactEmail: isEmail ? contact : null,
    status: partner.status === 'inactive' ? 'ended' : partner.status,
    notes: isEmail ? null : contact,
  };
}

/* ------------------------------------------------------------- sources */

export function percentFromApi(value: string | number | null | undefined): number | null {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value).replace('%', '').trim());
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : null;
}

export function sourceFromApi(source: ApiSource): AdminSource {
  return { ...source, accuracy: percentFromApi(source.accuracy), approvedBy: source.approvedBy ?? null };
}

export function sourceToApi(source: AdminSource): Record<string, unknown> {
  return {
    name: source.name,
    url: source.url ?? null,
    license: source.license ?? '',
    commercialUse: source.commercialUse,
    redistribution: source.redistribution,
    modification: source.modification,
    attributionRequired: source.attributionRequired,
    attributionText: source.attributionText ?? null,
    acquiredAt: source.acquiredAt ?? null,
    verifiedAt: source.verifiedAt ?? null,
    coverage: source.coverage ?? null,
    completeness: source.completeness ?? null,
    accuracy: source.accuracy == null ? null : `${source.accuracy}%`,
    notes: source.notes ?? null,
    approvalStatus: source.approvalStatus,
  };
}

/* ------------------------------------------------------------- airports */

/** The registry stores latitude/longitude; the UI works with `[lon, lat]` and an empty id for new records. */
export function airportToApi(record: AirportRecord): Record<string, unknown> {
  const coordinates = record.coordinates ?? null;
  return { ...record, id: record.id || undefined, longitude: coordinates ? coordinates[0] : null, latitude: coordinates ? coordinates[1] : null };
}

/** Maps a survey file entry to the dashboard's summary; the suggested value is kept only when it is one of the known levels. */
export function osmSurveyFromEntry(entry: { fetchedAt?: string; radiusM?: number; features?: number; levels?: string[]; gatesWithCode?: number; candidates?: number; suggestedOsmIndoorCoverage?: string } | null | undefined): OsmSurveySummary | null {
  if (!entry) return null;
  const suggested = entry.suggestedOsmIndoorCoverage;
  return {
    fetchedAt: entry.fetchedAt ?? null,
    radiusM: entry.radiusM ?? null,
    features: entry.features ?? null,
    levels: entry.levels ?? [],
    gatesWithCode: entry.gatesWithCode ?? null,
    candidates: entry.candidates ?? null,
    suggestedCoverage: suggested === 'none' || suggested === 'partial' || suggested === 'good' ? suggested : null,
  };
}

const MAP_FORMATS = new Set(['interactive', 'pdf', 'image', 'app', 'other']);
const REUSE_VALUES = new Set(['allowed', 'forbidden', 'unclear']);
const CONFIDENCE_VALUES = new Set(['high', 'medium', 'low']);
type Loose = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const obj = (v: unknown): Loose | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : null);
/** Keeps only objects with an https URL. */
function httpsLinks(items: unknown): (Loose & { url: string })[] {
  return Array.isArray(items) ? items.filter((i): i is Loose & { url: string } => !!obj(i) && typeof (i as Loose).url === 'string' && ((i as Loose).url as string).startsWith('https://')) : [];
}

/** Maps a catalogue entry (data/airports/map-sources.json) to the dashboard summary; invalid enum values become null or "other". */
export function mapSourcesFromEntry(entry: Loose | null | undefined): MapSourcesSummary | null {
  if (!entry) return null;
  const terms = obj(entry.termsOfUse);
  const osm = obj(entry.osmNotes);
  return {
    checkedAt: str(entry.checkedAt),
    confidence: CONFIDENCE_VALUES.has(entry.confidence as string) ? (entry.confidence as MapSourcesSummary['confidence']) : null,
    operator: str(entry.operator),
    officialMaps: httpsLinks(entry.officialMaps).map((m) => ({
      url: m.url,
      title: str(m.title),
      format: (MAP_FORMATS.has(m.format as string) ? m.format : 'other') as MapSourceFormat,
      terminals: str(m.terminals),
      levels: str(m.levels),
      notes: str(m.notes),
    })),
    terms: terms ? { url: str(terms.url), quote: str(terms.quote), reuse: REUSE_VALUES.has(terms.reuse as string) ? (terms.reuse as 'allowed' | 'forbidden' | 'unclear') : null } : null,
    provider: str(entry.thirdPartyMapProvider),
    openData: httpsLinks(entry.openData).map((d) => ({ url: d.url, title: str(d.title), licence: str(d.licence), format: str(d.format), notes: str(d.notes) })),
    commons: httpsLinks(entry.wikimediaCommons).map((c) => ({ url: c.url, title: str(c.title), licence: str(c.licence) })),
    osmNote: osm ? { url: str(osm.url), summary: str(osm.summary) } : null,
    partnerContactPage: str(entry.partnerContactPage),
  };
}
