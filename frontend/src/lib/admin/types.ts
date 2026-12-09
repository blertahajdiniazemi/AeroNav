import type { AirportRecord, Locale, LocalizedText, MapPackage, MapVersionInfo, MappingStatus, SourceRef } from '@/lib/map-package/types';
import type { ReadinessScore, ValidationIssue } from '@/lib/routing/validation';

export type Role = 'super_admin' | 'gis_admin' | 'data_reviewer' | 'airport_partner' | 'commercial_partner' | 'passenger';

export interface AdminUser {
  id: string;
  email: string;
  role: Role;
  createdAt: string;
  /** Only present in the response to an invitation; shown once and never stored client-side. */
  temporaryPassword?: string | null;
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface AdminSource extends SourceRef {
  approvalStatus: ApprovalStatus;
  completeness: number | null;
  accuracy: number | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
}

export interface AdminValidationReport {
  passed: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  readinessScore: ReadinessScore;
  licenceBlocked: boolean;
  unapprovedSources: string[];
  versionId: string | null;
}

export interface MapVersionRow extends MapVersionInfo {
  airportId: string;
  createdAt: string;
  readinessScore: number | null;
}

export interface ResearchRow {
  airportId: string;
  iata: string;
  name: string;
  country: string;
  countryCode: string;
  size: string | null;
  publicMap: 'yes' | 'no' | null;
  osmIndoor: 'none' | 'partial' | 'good' | null;
  mappedGates: number | null;
  mappedFacilities: number | null;
  floorPlans: 'available' | 'unavailable' | null;
  licensing: 'open' | 'restricted' | 'unknown' | null;
  routingReadiness: 'none' | 'partial' | 'ready' | null;
  freshness: string | null;
  effort: 'low' | 'medium' | 'high' | null;
  publicationStatus: MappingStatus;
  readinessScore: number | null;
  priority: 'high' | 'medium' | 'low' | null;
  notes: string | null;
  /** Survey counts from OpenStreetMap; null when the airport was not surveyed (or is fictional). */
  osmSurvey?: OsmSurveySummary | null;
  /** Where the airport's maps are published, from desk research; null when not researched (or fictional). */
  mapSources?: MapSourcesSummary | null;
}

export type ReportStatus = 'queued' | 'in_review' | 'approved' | 'rejected' | 'needs_info';

export interface CommunityReport {
  id: string;
  iata: string;
  type: string;
  description: string;
  targetType: 'gate' | 'facility' | 'route' | 'other';
  targetId?: string | null;
  locale: Locale;
  status: ReportStatus;
  createdAt: string;
  notes?: string | null;
}

export interface ImportRequest {
  airportId: string;
  sourceId: string;
  floorProperty: string;
  kindProperty: string;
  mode: 'merge' | 'replace';
  terminalId?: string;
  geojson: GeoJSON.FeatureCollection;
  fileName: string;
}

/** An IMDF archive (ZIP) for the server-side converter (backend `app.gis.imdf`). */
export interface ArchiveImportRequest {
  airportId: string;
  sourceId: string;
  mode: 'merge' | 'replace';
  terminalId?: string;
  file: Blob;
  fileName: string;
}

/** What the reviewer must decide because IMDF cannot express it (see docs/imdf-import.md). */
export type ImdfReviewCode = 'no_security_zones' | 'international_zones' | 'customs_not_in_imdf' | 'gate_status_unknown' | 'escalator_direction_unknown' | 'one_way_passages' | 'connectors_inferred';

/** Summary of one converted IMDF archive. */
export interface ImdfSummary {
  manifest: { version: string | null; created: string | null; generatedBy: string | null; language: string | null };
  venue: { name: LocalizedText | null; category: string | null; locality: string | null; country: string | null };
  floors: { floorId: string; ordinal: number; shortLabel: string; name: LocalizedText | null; category: string | null; buildings: number }[];
  buildings: string[];
  terminals: string[];
  featureCounts: Record<string, number>;
  featuresByKind: Record<string, number>;
  zones: Record<string, number>;
  candidates: Record<string, number>;
  skipped: Record<string, Record<string, number>>;
  review: ImdfReviewCode[];
}

export interface ImportResult {
  importId: string;
  format?: 'geojson' | 'imdf';
  featuresImported: number;
  featuresSkipped: number;
  zonesImported?: number;
  warnings: string[];
  floorsCreated: string[];
  draftVersionId: string | null;
  candidateCounts?: Record<string, number>;
  imdf?: ImdfSummary | null;
  /** Candidates of an IMDF import: in the import response only, later through `importCandidates`. */
  candidates?: GeoJSON.FeatureCollection;
}

/** A dry run: what an import would do to the current draft. Nothing is stored. */
export interface ImportPreview {
  dryRun: true;
  format: 'geojson' | 'imdf';
  fileName: string | null;
  featuresImported: number;
  featuresSkipped: number;
  zonesImported: number;
  floorsCreated: string[];
  warnings: string[];
  candidateCounts: Record<string, number>;
  imdf: ImdfSummary | null;
  sourceApproved: boolean;
}

export interface ImportRecord extends ImportResult {
  airportId: string;
  sourceId: string;
  sourceRef?: string | null;
  fileName: string;
  createdAt: string;
  status: 'completed' | 'failed';
}

/** Counters a backend does not record are `null` ("not tracked"), never 0. */
export interface AnalyticsSummary {
  dataMode: 'demo' | 'live';
  searches: number | null;
  routes: number;
  downloads: number | null;
  languages: Record<string, number>;
  categories: Record<string, number> | null;
}

export interface Partner {
  id: string;
  type: 'airport' | 'commercial';
  name: string;
  contact: string | null;
  status: 'prospect' | 'active' | 'inactive';
  sponsoredListings: number;
  /** Airport partners belong to one registry airport (the backend requires it). */
  airportId?: string | null;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  action: string;
  target: string;
  details?: string | null;
}

export class AdminError extends Error {
  constructor(
    public code: string,
    message?: string,
    public status = 400,
  ) {
    super(message ?? code);
  }
}

/** Report of the server-side routing graph generator (POST /admin/maps/generate-graph). */
export interface GenerateGraphReport {
  nodesCreated: number;
  edgesCreated: number;
  nodesRemoved: number;
  edgesRemoved: number;
  checkpointsCreated: number;
  gatesCreated: number;
  facilitiesCreated: number;
  floors: Record<string, Record<string, unknown>>;
  attached: Record<string, number>;
  unattached: { kind: string; id?: string | null; floorId?: string; reason?: string }[];
  zoneChangesForReview: string[];
  bridgedGaps: string[];
  warnings: string[];
}

export interface GenerateGraphOptions {
  floorIds?: string[];
  candidates?: GeoJSON.FeatureCollection | null;
  replaceGenerated?: boolean;
  sourceRef?: string | null;
}

export interface GenerateGraphResult {
  draftVersionId: string;
  report: GenerateGraphReport;
  draft: MapPackage;
}

/** Counts from the OpenStreetMap indoor coverage survey (data/airports/osm-indoor-coverage.json). */
export interface OsmSurveySummary {
  fetchedAt: string | null;
  radiusM: number | null;
  features: number | null;
  levels: string[];
  gatesWithCode: number | null;
  candidates: number | null;
  suggestedCoverage: 'none' | 'partial' | 'good' | null;
}

export type MapSourceFormat = 'interactive' | 'pdf' | 'image' | 'app' | 'other';

export interface MapSourceLink {
  url: string;
  title: string | null;
  format: MapSourceFormat;
  terminals: string | null;
  levels: string | null;
  notes: string | null;
}

/** Published maps of a real airport as found on the internet: links for reviewers, nothing is imported from them. */
export interface MapSourcesSummary {
  checkedAt: string | null;
  confidence: 'high' | 'medium' | 'low' | null;
  operator: string | null;
  officialMaps: MapSourceLink[];
  terms: { url: string | null; quote: string | null; reuse: 'allowed' | 'forbidden' | 'unclear' | null } | null;
  provider: string | null;
  openData: { url: string; title: string | null; licence: string | null; format: string | null; notes: string | null }[];
  commons: { url: string; title: string | null; licence: string | null }[];
  osmNote: { url: string | null; summary: string | null } | null;
  partnerContactPage: string | null;
}

export interface AdminProvider {
  readonly mode: 'demo' | 'api';
  login(email: string, password: string): Promise<AdminUser>;
  logout(): Promise<void>;
  me(): Promise<AdminUser | null>;
  /** Replaces the signed-in user's password; rejects with code `invalidPassword` when the current password is wrong. */
  changePassword(currentPassword: string, newPassword: string): Promise<void>;

  listAirports(): Promise<AirportRecord[]>;
  getAirport(id: string): Promise<AirportRecord | null>;
  saveAirport(record: AirportRecord): Promise<AirportRecord>;

  getDraft(airportId: string): Promise<MapPackage | null>;
  saveDraft(airportId: string, pkg: MapPackage): Promise<MapPackage>;
  createDraft(airportId: string): Promise<MapPackage>;
  /** Derives a routing graph from the draft's corridor polygons on the server; rejects with `notAvailable` in demo mode. */
  generateGraph(airportId: string, options: GenerateGraphOptions): Promise<GenerateGraphResult>;

  listSources(): Promise<AdminSource[]>;
  saveSource(source: AdminSource): Promise<AdminSource>;

  importGeoJSON(req: ImportRequest): Promise<ImportResult>;
  /** Converts an IMDF archive on the server and reports what an import would do; stores nothing. Rejects with `notAvailable` in demo mode. */
  previewArchive(req: ArchiveImportRequest): Promise<ImportPreview>;
  /** Imports an IMDF archive into the draft (server-side conversion). Rejects with `notAvailable` in demo mode. */
  importArchive(req: ArchiveImportRequest): Promise<ImportResult>;
  /** Gate / facility / door / connector candidates an IMDF import produced, for the map editor. */
  importCandidates(importId: string): Promise<GeoJSON.FeatureCollection>;
  listImports(): Promise<ImportRecord[]>;

  validate(airportId: string): Promise<AdminValidationReport>;
  listVersions(airportId: string): Promise<MapVersionRow[]>;
  publish(airportId: string, version: string, changelog: string): Promise<MapVersionRow>;
  rollback(airportId: string, versionId: string): Promise<MapVersionRow>;

  listResearch(): Promise<ResearchRow[]>;
  saveResearch(row: ResearchRow): Promise<ResearchRow>;

  listReports(): Promise<CommunityReport[]>;
  moderateReport(id: string, status: ReportStatus, notes?: string): Promise<CommunityReport>;
  submitReport(report: Omit<CommunityReport, 'id' | 'status' | 'createdAt'>): Promise<CommunityReport>;

  analytics(): Promise<AnalyticsSummary>;
  listUsers(): Promise<AdminUser[]>;
  setRole(id: string, role: Role): Promise<AdminUser>;
  inviteUser(email: string, role: Role): Promise<AdminUser>;
  listPartners(): Promise<Partner[]>;
  addPartner(p: Omit<Partner, 'id'>): Promise<Partner>;
  listAudit(): Promise<AuditEntry[]>;
}
