import type { AirportRecord, MapPackage } from '@/lib/map-package/types';

export interface Coverage {
  iata: string;
  mappingStatus: AirportRecord['mappingStatus'];
  navigationAvailable: boolean;
  mapVersion: string | null;
  lastVerifiedAt: string | null;
  fictional: boolean;
  counts: { terminals: number; floors: number; gates: number; facilities: number; nodes: number; edges: number } | null;
}

/**
 * Read access to airport data. `static` serves bundled data (standalone embed, offline fallback);
 * `api` talks to the FastAPI backend and falls back to downloaded packages and bundled data.
 */
export interface AirportDataProvider {
  readonly mode: 'static' | 'api';
  listAirports(): Promise<AirportRecord[]>;
  getAirport(iata: string): Promise<AirportRecord | null>;
  getMapPackage(iata: string): Promise<MapPackage | null>;
  getCoverage(iata: string): Promise<Coverage | null>;
  /** Fetch the downloadable package (for offline storage). */
  downloadPackage(iata: string): Promise<MapPackage | null>;
}

export function coverageOf(pkg: MapPackage | null, record: AirportRecord): Coverage {
  return {
    iata: record.iata,
    mappingStatus: pkg ? pkg.airport.mappingStatus : record.mappingStatus,
    navigationAvailable: !!pkg && pkg.airport.navigationAvailable,
    mapVersion: pkg?.version.version ?? record.mapVersion,
    lastVerifiedAt: pkg?.airport.lastVerifiedAt ?? record.lastVerifiedAt,
    fictional: pkg?.airport.fictional ?? record.fictional,
    counts: pkg
      ? { terminals: pkg.terminals.length, floors: pkg.floors.length, gates: pkg.gates.length, facilities: pkg.facilities.length, nodes: pkg.nodes.length, edges: pkg.edges.length }
      : null,
  };
}
