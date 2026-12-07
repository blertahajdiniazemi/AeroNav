import type { AirportRecord, AirportSize, OperatingStatus } from '@/lib/map-package/types';
import registry from '../../../../data/airports/airports.json';
import coverageFile from '../../../../data/airports/osm-indoor-coverage.json';
import sourcesFile from '../../../../data/airports/map-sources.json';
import aliasFile from '../../../../data/airports/search-aliases.json';

/** Shape of `data/airports/airports.json` (research registry seed). */
export interface RegistryAirport {
  iata: string;
  alternateIata?: string[];
  icao: string | null;
  name: string;
  localName: string | null;
  city: string;
  country: string;
  countryCode: string;
  latitude: number;
  longitude: number;
  timezone: string;
  website: string | null;
  operator?: string | null;
  terminals?: string[];
  terminalsNote?: string | null;
  operatingStatus?: string;
  size?: string | null;
  annualPassengers?: { value: number; year: number; source: string } | null;
  sources?: { title: string; url: string; accessedAt: string; usedFor?: string[] }[];
  verification?: { status: string; verifiedAt: string | null; notes?: string };
  mappingStatus?: string;
}

const OPERATING: OperatingStatus[] = ['operational', 'limited', 'closed', 'unverified', 'fictional'];
const SIZES: AirportSize[] = ['small', 'medium', 'large', 'hub'];

export function toAirportRecord(r: RegistryAirport): AirportRecord {
  return {
    id: r.iata.toLowerCase(),
    iata: r.iata,
    alternateIata: r.alternateIata ?? [],
    icao: r.icao,
    name: r.name,
    localName: r.localName,
    city: r.city,
    country: r.country,
    countryCode: r.countryCode,
    coordinates: [r.longitude, r.latitude],
    timezone: r.timezone,
    website: r.website,
    terminals: r.terminals ?? [],
    mappingStatus: 'basic_information',
    navigationAvailable: false,
    fictional: false,
    operatingStatus: OPERATING.includes(r.operatingStatus as OperatingStatus) ? (r.operatingStatus as OperatingStatus) : 'unverified',
    size: SIZES.includes(r.size as AirportSize) ? (r.size as AirportSize) : null,
    mapVersion: null,
    lastVerifiedAt: r.verification?.verifiedAt ?? null,
    licensing: { status: 'not_applicable' },
    sources: (r.sources ?? []).map((s, i) => ({
      id: `${r.iata.toLowerCase()}-src-${i}`,
      name: s.title,
      url: s.url,
      license: 'reference-only',
      commercialUse: false,
      redistribution: false,
      modification: false,
      attributionRequired: true,
      acquiredAt: s.accessedAt,
      verifiedAt: s.accessedAt,
      notes: s.usedFor ? `Used for: ${s.usedFor.join(', ')}` : null,
    })),
  };
}

export const registryAirports: AirportRecord[] = (registry as { airports: RegistryAirport[] }).airports.map(toAirportRecord);
export const registryExtras: Record<string, RegistryAirport> = Object.fromEntries((registry as { airports: RegistryAirport[] }).airports.map((a) => [a.iata, a]));
export const searchAliases: Record<string, string[]> = (aliasFile as { aliases: Record<string, string[]> }).aliases;

/** One entry of `data/airports/osm-indoor-coverage.json` (backend/scripts/survey_osm_indoor.py): counts only, no geometry. */
export interface OsmCoverageEntry {
  iata: string;
  fetchedAt?: string;
  radiusM?: number;
  features?: number;
  levels?: string[];
  gatesWithCode?: number;
  candidates?: number;
  suggestedOsmIndoorCoverage?: string;
}
const coverage = coverageFile as { schema?: string; airports?: Record<string, OsmCoverageEntry> };
export const osmCoverageSurvey: Record<string, OsmCoverageEntry> = coverage.schema === 'aeronav.osm-indoor-coverage/1' ? (coverage.airports ?? {}) : {};

const sources = sourcesFile as { schema?: string; airports?: Record<string, Record<string, unknown>> };
/** Published-map catalogue entries by IATA code (reference links for reviewers; nothing is imported from them). */
export const airportMapSources: Record<string, Record<string, unknown>> = sources.schema === 'aeronav.airport-map-sources/1' ? (sources.airports ?? {}) : {};
