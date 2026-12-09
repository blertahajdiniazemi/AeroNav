/**
 * AeroNav map package format — `aeronav.map-package/1`.
 *
 * A map package is the complete, versioned, self-contained description of one airport's
 * indoor map: terminals, floors, security zones, drawable geometry, gates, facilities,
 * checkpoints and the routing graph. The same JSON document is
 *   - produced by the backend (`GET /api/airports/{iata}/map`, `GET /api/maps/download`),
 *   - stored in IndexedDB for offline use,
 *   - bundled statically in the standalone embed build,
 *   - and consumed by both routing engines (TypeScript here, Python in the backend).
 *
 * Keep this file in sync with `backend/app/schemas/map_package.py`.
 */

export type Locale = 'en' | 'sq' | 'de';

/** Text in all supported languages. English is always present. */
export type LocalizedText = { en: string; sq?: string; de?: string } & Partial<Record<Locale, string>>;

export type LonLat = [number, number];

export type MappingStatus =
  | 'fully_mapped_verified'
  | 'partially_mapped'
  | 'basic_information'
  | 'mapping_in_progress'
  | 'navigation_unavailable';

export type OperatingStatus = 'operational' | 'limited' | 'closed' | 'unverified' | 'fictional';
export type AirportSize = 'small' | 'medium' | 'large' | 'hub';
export type LicensingStatus = 'cleared' | 'pending' | 'blocked' | 'not_applicable';

export interface SourceRef {
  id: string;
  name: string;
  url: string | null;
  license: string;
  commercialUse: boolean;
  redistribution: boolean;
  modification: boolean;
  attributionRequired: boolean;
  attributionText?: string | null;
  acquiredAt: string | null;
  verifiedAt: string | null;
  coverage?: string | null;
  notes?: string | null;
}

export interface AirportRecord {
  id: string;
  iata: string;
  alternateIata: string[];
  icao: string | null;
  name: string;
  localName: string | null;
  city: string;
  country: string;
  countryCode: string;
  coordinates: LonLat;
  timezone: string;
  website: string | null;
  terminals: string[];
  mappingStatus: MappingStatus;
  navigationAvailable: boolean;
  fictional: boolean;
  operatingStatus: OperatingStatus;
  size?: AirportSize | null;
  mapVersion: string | null;
  lastVerifiedAt: string | null;
  licensing?: { status: LicensingStatus; summary?: string | null };
  notice?: LocalizedText | null;
  sources?: SourceRef[];
}

export interface MapVersionInfo {
  id: string;
  version: string;
  status: 'draft' | 'published' | 'rolled_back' | 'archived';
  publishedAt: string | null;
  changelog?: string | null;
  attribution: string[];
  sources: SourceRef[];
}

export interface Terminal {
  id: string;
  code: string;
  name: LocalizedText;
  description?: LocalizedText | null;
  floorIds: string[];
  /** [southWest, northEast]; null until the outline is known (e.g. a terminal the graph generator created). */
  bounds: [LonLat, LonLat] | null;
}

export interface Floor {
  id: string;
  level: number;
  code: string;
  shortLabel: string;
  name: LocalizedText;
  ordinal: number;
}

export type ZoneKind =
  | 'landside'
  | 'airside'
  | 'airside_international'
  | 'arrivals'
  | 'arrivals_international'
  | 'restricted'
  | 'unknown';

export interface SecurityZone {
  id: string;
  floorId: string;
  terminalId: string | null;
  zone: ZoneKind;
  name: LocalizedText;
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon;
}

export type FeatureKind =
  | 'building'
  | 'exterior'
  | 'restricted'
  | 'corridor'
  | 'checkpoint_area'
  | 'room'
  | 'wall'
  | 'void';

export interface MapFeatureProperties {
  kind: FeatureKind;
  floorId: string;
  terminalId?: string;
  zone?: ZoneKind | 'restricted';
  name?: LocalizedText;
  /** A facility category for rooms and shops; `security` / `passport` / `customs` on checkpoint areas. */
  category?: FacilityCategory | CheckpointType;
  facilityId?: string;
  [key: string]: unknown;
}

export type MapFeature = GeoJSON.Feature<GeoJSON.Geometry, MapFeatureProperties>;

export interface Gate {
  id: string;
  code: string;
  terminalId: string;
  floorId: string;
  zone: ZoneKind;
  coordinates: LonLat;
  nodeId: string;
  status: 'open' | 'closed' | 'unknown';
}

export type FacilityCategory =
  | 'restaurant' | 'cafe' | 'fast_food' | 'duty_free' | 'fashion' | 'electronics' | 'shop'
  | 'pharmacy' | 'toilets' | 'baby_care' | 'family' | 'prayer_room' | 'smoking_area' | 'lounge'
  | 'charging' | 'atm' | 'currency_exchange' | 'medical' | 'information' | 'taxi' | 'train' | 'bus'
  | 'car_rental' | 'parking' | 'check_in' | 'self_check_in' | 'baggage_claim' | 'baggage_services';

export interface Facility {
  id: string;
  category: FacilityCategory;
  name: LocalizedText;
  description: LocalizedText | null;
  terminalId: string | null;
  floorId: string;
  zone: ZoneKind;
  coordinates: LonLat;
  nodeId: string;
  openingHours: { text: string } | null;
  contact?: string | null;
  website?: string | null;
  accessibility: { wheelchair: 'yes' | 'no' | 'unknown' };
  source: string;
  verifiedAt: string | null;
  sponsored: boolean;
}

export type CheckpointType = 'security' | 'passport' | 'customs';

export interface Checkpoint {
  id: string;
  type: CheckpointType;
  name: LocalizedText;
  floorId: string;
  terminalId: string | null;
  fromZone: ZoneKind;
  toZone: ZoneKind;
  coordinates: LonLat;
  edgeIds: string[];
}

export type NodeType =
  | 'corridor' | 'junction' | 'gate' | 'facility' | 'elevator' | 'escalator' | 'stairs'
  | 'checkpoint' | 'entrance' | 'landmark';

export interface NavNode {
  id: string;
  floorId: string;
  terminalId: string | null;
  zone: ZoneKind;
  coordinates: LonLat;
  type: NodeType;
  accessible: boolean;
  name: LocalizedText | null;
  refId: string | null;
}

export type EdgeType =
  | 'corridor' | 'door' | 'elevator' | 'escalator' | 'stairs' | 'moving_walkway' | 'skybridge'
  | 'shuttle' | 'security_checkpoint' | 'passport_control' | 'customs';

export const VERTICAL_EDGE_TYPES: ReadonlySet<EdgeType> = new Set(['elevator', 'escalator', 'stairs']);
export const CHECKPOINT_EDGE_TYPES: ReadonlySet<EdgeType> = new Set([
  'security_checkpoint',
  'passport_control',
  'customs',
]);

export interface NavEdge {
  id: string;
  from: string;
  to: string;
  type: EdgeType;
  distanceM: number;
  /** Fixed duration for non-walking edges (elevators, escalators, stairs). Null = derive from distance. */
  durationS: number | null;
  direction: 'both' | 'oneway';
  accessible: boolean;
  status: 'open' | 'closed';
  floorIds: string[];
  checkpointId: string | null;
  zoneTransition: boolean;
}

export interface RoutingDefaults {
  walkingSpeedMps: number;
  checkpointPenaltyM: number;
  movingWalkwayFactor: number;
  floorChangeNominalM: number;
}

export interface MapPackage {
  schema: 'aeronav.map-package/1';
  airport: AirportRecord;
  version: MapVersionInfo;
  coordinateSystem?: { crs: string; note?: string };
  terminals: Terminal[];
  floors: Floor[];
  zones: SecurityZone[];
  features: GeoJSON.FeatureCollection<GeoJSON.Geometry, MapFeatureProperties>;
  gates: Gate[];
  facilities: Facility[];
  checkpoints: Checkpoint[];
  nodes: NavNode[];
  edges: NavEdge[];
  routingDefaults?: RoutingDefaults;
}

/** Pick a localized string with English fallback. Brand names are stored identically in all locales. */
export function lt(text: LocalizedText | string | null | undefined, locale: Locale): string {
  if (!text) return '';
  if (typeof text === 'string') return text;
  return text[locale] ?? text.en ?? '';
}
