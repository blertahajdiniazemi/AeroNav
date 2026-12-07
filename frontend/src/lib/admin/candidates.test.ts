import { describe, expect, it } from 'vitest';
import type { AirportRecord, LocalizedText, MapPackage } from '@/lib/map-package/types';
import { placeCandidates, summarizeCandidates } from './candidates';
import { addFloor, emptyPackage } from './draft';

const airport: AirportRecord = {
  id: 'tst', iata: 'TST', icao: null, name: 'Test Field', localName: null, city: 'Testville', country: 'Fictional', countryCode: 'XX', latitude: 0.1, longitude: 0.1, timezone: 'UTC',
  website: null, operatingStatus: 'fictional', fictional: true, mappingStatus: 'mapping_in_progress', navigationAvailable: false, mapVersion: null, notice: null, lastVerifiedAt: null, size: 'small', terminals: [],
} as unknown as AirportRecord;

function base(): MapPackage {
  let pkg = addFloor(emptyPackage(airport), 1, { en: 'Level 1' });
  pkg = { ...pkg, terminals: [{ id: 'T', code: 'T', name: { en: 'Terminal T' }, floorIds: ['L0', 'L1'], bounds: [[0.1, 0.1], [0.2, 0.2]] }], zones: [{ id: 'z1', floorId: 'L1', terminalId: 'T', zone: 'airside', name: { en: 'Airside' }, geometry: { type: 'Polygon', coordinates: [[[0.1, 0.1], [0.2, 0.1], [0.2, 0.2], [0.1, 0.2], [0.1, 0.1]]] } }] };
  return pkg;
}

const candidates: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { candidate: 'gate', code: 'a12', levels: [1], osmId: 'node/1' }, geometry: { type: 'Point', coordinates: [0.15, 0.15] } },
    { type: 'Feature', properties: { candidate: 'gate', levels: [1], osmId: 'node/2' }, geometry: { type: 'Point', coordinates: [0.15, 0.16] } },
    { type: 'Feature', properties: { candidate: 'gate', code: 'A12', levels: [1], osmId: 'node/3' }, geometry: { type: 'Point', coordinates: [0.15, 0.17] } },
    { type: 'Feature', properties: { candidate: 'facility', category: 'cafe', levels: [0], name: 'Corner café', 'name:de': 'Eckcafé', wheelchair: 'yes', opening_hours: 'Mo-Su 06:00-22:00' }, geometry: { type: 'Point', coordinates: [0.11, 0.11] } },
    { type: 'Feature', properties: { candidate: 'facility', category: 'toilets', levels: [0] }, geometry: { type: 'Point', coordinates: [0.12, 0.11] } },
    { type: 'Feature', properties: { candidate: 'facility', category: 'casino', levels: [0] }, geometry: { type: 'Point', coordinates: [0.12, 0.12] } },
    { type: 'Feature', properties: { candidate: 'entrance', levels: [0], name: 'North entrance' }, geometry: { type: 'Point', coordinates: [0.1, 0.1] } },
    { type: 'Feature', properties: { candidate: 'connector', connectorType: 'escalator', direction: 'up', levels: [0, 1] }, geometry: { type: 'Point', coordinates: [0.13, 0.13] } },
    { type: 'Feature', properties: { candidate: 'connector', connectorType: 'elevator', levels: [0, 1, 2] }, geometry: { type: 'Point', coordinates: [0.14, 0.13] } },
    { type: 'Feature', properties: { candidate: 'connector', connectorType: 'stairs', levels: [3] }, geometry: { type: 'Point', coordinates: [0.14, 0.14] } },
    { type: 'Feature', properties: { candidate: 'door', levels: [0] }, geometry: { type: 'Point', coordinates: [0.1, 0.12] } },
    { type: 'Feature', properties: { candidate: 'gate', code: 'B1', levels: [7] }, geometry: { type: 'Point', coordinates: [0.1, 0.12] } },
    { type: 'Feature', properties: { kind: 'corridor' }, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
  ],
};

describe('candidates from the OpenStreetMap converter', () => {
  it('summarises a candidates file and rejects plain GeoJSON', () => {
    const summary = summarizeCandidates({ ...candidates, attribution: '© OpenStreetMap contributors' });
    expect(summary).toMatchObject({ total: 12, byKind: { gate: 4, facility: 3, entrance: 1, connector: 3, door: 1 }, levels: [0, 1, 2, 3, 7], attribution: '© OpenStreetMap contributors' });
    expect(summarizeCandidates({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { kind: 'room' }, geometry: { type: 'Point', coordinates: [0, 0] } }] })).toBeNull();
    expect(summarizeCandidates('nope')).toBeNull();
  });

  it('places gates, facilities, entrances and connectors without connecting them and without inventing status', () => {
    const pkg = base();
    const categoryName = (c: string): LocalizedText => ({ en: `category ${c}` });
    const r = placeCandidates(pkg, candidates, { source: 'src_osm', categoryName });
    expect([r.gates, r.facilities, r.entrances, r.connectors]).toEqual([1, 2, 1, 2]);
    expect(r.skipped).toEqual({ noCode: 1, duplicateGate: 1, unknownCategory: 1, noFloor: 2, unknownKind: 1 }); // B1 on level 7 and the stairs on level 3 have no floor
    const gate = r.pkg.gates[0];
    expect(gate).toMatchObject({ code: 'A12', status: 'unknown', terminalId: 'T', floorId: 'L1', zone: 'airside' });
    const gateNode = r.pkg.nodes.find((n) => n.id === gate.nodeId)!;
    expect(gateNode).toMatchObject({ type: 'gate', refId: gate.id, zone: 'airside', floorId: 'L1' });
    const cafe = r.pkg.facilities.find((f) => f.category === 'cafe')!;
    expect(cafe).toMatchObject({ name: { en: 'Corner café', de: 'Eckcafé' }, source: 'src_osm', accessibility: { wheelchair: 'yes' }, openingHours: { text: 'Mo-Su 06:00-22:00' }, verifiedAt: null, sponsored: false, zone: 'unknown' });
    const toilets = r.pkg.facilities.find((f) => f.category === 'toilets')!;
    expect(toilets.name).toEqual({ en: 'category toilets' });
    expect(r.pkg.nodes.filter((n) => n.type === 'entrance')).toHaveLength(1);
    // connectors: one node per level, vertical edges between consecutive levels; the escalator is one-way upwards
    const escalatorNodes = r.pkg.nodes.filter((n) => n.type === 'escalator');
    expect(escalatorNodes.map((n) => n.floorId).sort()).toEqual(['L0', 'L1']);
    const escalatorEdge = r.pkg.edges.find((e) => e.type === 'escalator')!;
    expect(escalatorEdge).toMatchObject({ direction: 'oneway', accessible: false, durationS: 30 });
    expect(r.pkg.nodes.find((n) => n.id === escalatorEdge.from)!.floorId).toBe('L0');
    const elevatorEdges = r.pkg.edges.filter((e) => e.type === 'elevator');
    expect(elevatorEdges).toHaveLength(1); // level 2 has no floor in the package: only L0 ↔ L1
    expect(elevatorEdges[0]).toMatchObject({ direction: 'both', accessible: true, durationS: 70 });
    // nothing is connected to a corridor network: only the vertical edges exist
    expect(r.pkg.edges).toHaveLength(2);
    expect(r.nodeIds).toHaveLength(1 + 2 + 1 + 2 + 2);
    // the input package is untouched
    expect(pkg.gates).toHaveLength(0);
    expect(pkg.nodes).toHaveLength(0);
  });

  it('restricts placement to the requested floors', () => {
    const r = placeCandidates(base(), candidates, { source: 'src_osm', categoryName: () => ({ en: 'x' }), floorIds: ['L1'] });
    expect([r.gates, r.facilities, r.entrances, r.connectors]).toEqual([1, 0, 0, 0]);
    expect(r.skipped).toEqual({ noCode: 1, duplicateGate: 1, noFloor: 6, singleLevelConnector: 2, unknownKind: 1 });
  });
});
