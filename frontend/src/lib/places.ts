import type { IconKey } from '@/components/map/palette';
import type { Facility, FacilityCategory, Gate, Locale, LocalizedText, LonLat, MapPackage, ZoneKind } from '@/lib/map-package/types';
import { lt } from '@/lib/map-package/types';
import type { PlaceRef } from '@/lib/state/session';

export type PlaceKind = 'gate' | 'facility' | 'checkpoint' | 'vertical' | 'entrance' | 'landmark';

export interface Place {
  key: string;
  kind: PlaceKind;
  id: string;
  nodeId: string;
  icon: IconKey;
  name: LocalizedText;
  floorId: string;
  terminalId: string | null;
  zone: ZoneKind;
  coordinates: LonLat;
  category?: FacilityCategory;
  facility?: Facility;
  gate?: Gate;
}

export type PlaceGroup = 'all' | 'gates' | 'toilets' | 'food' | 'shops' | 'lounges' | 'transport' | 'checkin' | 'services';

export const PLACE_GROUPS: PlaceGroup[] = ['all', 'gates', 'food', 'toilets', 'shops', 'checkin', 'lounges', 'transport', 'services'];

/** Translation key for each place group label. */
export const GROUP_LABEL_KEY: Record<PlaceGroup, string> = {
  all: 'facilities.categories.all',
  gates: 'facilities.categories.gate',
  toilets: 'facilities.categories.toilets',
  food: 'home.shortcuts.restaurants',
  shops: 'facilities.categories.shop',
  lounges: 'facilities.categories.lounge',
  transport: 'home.shortcuts.transport',
  checkin: 'facilities.categories.check_in',
  services: 'facilities.categories.information',
};

const GROUP_OF: Partial<Record<FacilityCategory, PlaceGroup>> = {
  restaurant: 'food',
  cafe: 'food',
  fast_food: 'food',
  duty_free: 'shops',
  fashion: 'shops',
  electronics: 'shops',
  shop: 'shops',
  pharmacy: 'services',
  toilets: 'toilets',
  baby_care: 'toilets',
  family: 'toilets',
  prayer_room: 'services',
  smoking_area: 'services',
  lounge: 'lounges',
  charging: 'services',
  atm: 'services',
  currency_exchange: 'services',
  medical: 'services',
  information: 'services',
  taxi: 'transport',
  train: 'transport',
  bus: 'transport',
  car_rental: 'transport',
  parking: 'transport',
  check_in: 'checkin',
  self_check_in: 'checkin',
  baggage_claim: 'checkin',
  baggage_services: 'checkin',
};

export function placeGroup(p: Place): PlaceGroup {
  if (p.kind === 'gate') return 'gates';
  if (p.kind === 'facility' && p.category) return GROUP_OF[p.category] ?? 'services';
  return 'services';
}

const cache = new WeakMap<MapPackage, Place[]>();

/** Every selectable place of a package: gates, facilities, checkpoints, vertical connections, entrances, landmarks. */
export function collectPlaces(pkg: MapPackage): Place[] {
  let places = cache.get(pkg);
  if (places) return places;
  places = [];
  const nodeById = new Map(pkg.nodes.map((n) => [n.id, n]));
  for (const g of pkg.gates) {
    places.push({ key: `gate:${g.id}`, kind: 'gate', id: g.id, nodeId: g.nodeId, icon: 'gate', name: { en: `Gate ${g.code}`, sq: `Porta ${g.code}`, de: `Gate ${g.code}` }, floorId: g.floorId, terminalId: g.terminalId, zone: g.zone, coordinates: g.coordinates, gate: g });
  }
  for (const f of pkg.facilities) {
    places.push({ key: `facility:${f.id}`, kind: 'facility', id: f.id, nodeId: f.nodeId, icon: f.category, name: f.name, floorId: f.floorId, terminalId: f.terminalId, zone: f.zone, coordinates: f.coordinates, category: f.category, facility: f });
  }
  for (const c of pkg.checkpoints) {
    const node = pkg.nodes.find((n) => n.refId === c.id && n.type === 'checkpoint') ?? pkg.nodes.find((n) => n.type === 'checkpoint' && n.floorId === c.floorId && n.coordinates[0] === c.coordinates[0] && n.coordinates[1] === c.coordinates[1]);
    if (!node) continue;
    places.push({ key: `node:${node.id}`, kind: 'checkpoint', id: node.id, nodeId: node.id, icon: c.type, name: c.name, floorId: c.floorId, terminalId: c.terminalId, zone: c.fromZone, coordinates: c.coordinates });
  }
  const seen = new Set<string>();
  for (const n of pkg.nodes) {
    if (n.type === 'elevator' || n.type === 'escalator' || n.type === 'stairs') {
      const k = `${n.type}:${n.floorId}:${n.coordinates.join(',')}`;
      if (seen.has(k)) continue;
      seen.add(k);
      places.push({ key: `node:${n.id}`, kind: 'vertical', id: n.id, nodeId: n.id, icon: n.type, name: n.name ?? { en: n.type }, floorId: n.floorId, terminalId: n.terminalId, zone: n.zone, coordinates: n.coordinates });
    } else if (n.type === 'entrance') {
      places.push({ key: `node:${n.id}`, kind: 'entrance', id: n.id, nodeId: n.id, icon: 'entrance', name: n.name ?? { en: 'Entrance' }, floorId: n.floorId, terminalId: n.terminalId, zone: n.zone, coordinates: n.coordinates });
    } else if (n.type === 'landmark') {
      places.push({ key: `node:${n.id}`, kind: 'landmark', id: n.id, nodeId: n.id, icon: 'landmark', name: n.name ?? { en: 'Landmark' }, floorId: n.floorId, terminalId: n.terminalId, zone: n.zone, coordinates: n.coordinates });
    }
  }
  // Resolve node ids that reference non-existing nodes defensively.
  places = places.filter((p) => nodeById.has(p.nodeId));
  cache.set(pkg, places);
  return places;
}

export function placeByKey(pkg: MapPackage, key: string): Place | undefined {
  return collectPlaces(pkg).find((p) => p.key === key);
}

export function placeFromRef(pkg: MapPackage, ref: PlaceRef | null | undefined): Place | undefined {
  if (!ref) return undefined;
  const places = collectPlaces(pkg);
  return places.find((p) => p.nodeId === ref.nodeId && (p.kind === ref.kind || ref.kind === 'node')) ?? places.find((p) => p.nodeId === ref.nodeId);
}

export function placeToRef(p: Place): PlaceRef {
  return { kind: p.kind === 'gate' ? 'gate' : p.kind === 'facility' ? 'facility' : 'node', id: p.kind === 'gate' || p.kind === 'facility' ? p.id : p.nodeId, nodeId: p.nodeId };
}

/** Compact URL token for a place reference (`gate:A12`, `facility:fac_x`, `node:n_x`). */
export function refToToken(ref: PlaceRef): string {
  return `${ref.kind}:${ref.id}`;
}

export function tokenToRef(pkg: MapPackage, token: string | null | undefined): PlaceRef | null {
  if (!token) return null;
  const idx = token.indexOf(':');
  if (idx < 0) return null;
  const kind = token.slice(0, idx);
  const id = token.slice(idx + 1);
  if (kind === 'gate') {
    const g = pkg.gates.find((x) => x.id === id || x.code.toUpperCase() === id.toUpperCase());
    return g ? { kind: 'gate', id: g.id, nodeId: g.nodeId } : null;
  }
  if (kind === 'facility') {
    const f = pkg.facilities.find((x) => x.id === id);
    return f ? { kind: 'facility', id: f.id, nodeId: f.nodeId } : null;
  }
  if (kind === 'node') {
    const n = pkg.nodes.find((x) => x.id === id);
    return n ? { kind: 'node', id: n.id, nodeId: n.id } : null;
  }
  return null;
}

export function placeName(p: Place | undefined, locale: Locale): string {
  return p ? lt(p.name, locale) : '';
}

/** Search places by name, gate code or category label (already translated by the caller). */
export function searchPlaces(places: Place[], query: string, locale: Locale, categoryLabel: (c: string) => string): Place[] {
  const q = query.trim().toLowerCase();
  if (!q) return places;
  return places.filter((p) => {
    const name = lt(p.name, locale).toLowerCase();
    if (name.includes(q)) return true;
    if (p.gate && p.gate.code.toLowerCase().includes(q)) return true;
    const cat = p.category ?? (p.kind === 'gate' ? 'gate' : p.kind === 'checkpoint' || p.kind === 'vertical' || p.kind === 'entrance' ? p.icon : undefined);
    return !!cat && categoryLabel(cat).toLowerCase().includes(q);
  });
}
