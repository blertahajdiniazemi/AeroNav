import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AirportRecord, MapPackage } from '@/lib/map-package/types';
import { validatePackage } from '@/lib/routing/validation';
import { addFloor, emptyPackage, importFeatures, levelFromFloorRef } from './draft';
import { localizedMessage } from './localized';

const airport = {
  id: 'tst', iata: 'TST', icao: null, name: 'Test Field', localName: null, city: 'Testville', country: 'Fictional', countryCode: 'XX', latitude: 0, longitude: 0.009, timezone: 'UTC',
  website: null, operatingStatus: 'fictional', fictional: true, mappingStatus: 'mapping_in_progress', navigationAvailable: false, mapVersion: null, notice: null, lastVerifiedAt: null, size: 'small', terminals: [],
} as unknown as AirportRecord;

const square = (x: number, y: number, d = 0.0001): GeoJSON.Polygon => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const opts = { floorProperty: 'floorId', kindProperty: 'kind', mode: 'merge' as const, sourceId: 'src_test' };

function withTerminal(pkg: MapPackage): MapPackage {
  return { ...pkg, terminals: [{ id: 'T', code: 'T', name: { en: 'Terminal T' }, floorIds: ['L0'], bounds: null }] };
}

describe('localizedMessage', () => {
  it('renders a message in every supported language', () => {
    expect(localizedMessage('common.labels.level', { level: -1 })).toEqual({ en: 'Level -1', sq: 'Kati -1', de: 'Ebene -1' });
    expect(localizedMessage('map.zones.airside_international').de).toBe('Internationaler Bereich');
  });
});

describe('importFeatures', () => {
  it('reads floor references such as 1, L-1 and LB1', () => {
    expect(levelFromFloorRef('1')).toBe(1);
    expect(levelFromFloorRef('L-1')).toBe(-1);
    expect(levelFromFloorRef('LB2')).toBe(-2);
    expect(levelFromFloorRef('mezzanine')).toBeNull();
  });

  it('creates missing floors with translated names and puts the features on them', () => {
    const geojson: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { kind: 'corridor', floorId: 'L-1' }, geometry: square(0, 0) },
        { type: 'Feature', properties: { kind: 'corridor', floorId: '2', name: 'Pier', 'name:sq': 'Kalata' }, geometry: square(0, 0) },
        { type: 'Feature', properties: { kind: 'room', floorId: 'mezzanine' }, geometry: square(0, 0) },
      ],
    };
    const r = importFeatures(withTerminal(emptyPackage(airport)), geojson, opts);
    expect(r.imported).toBe(2);
    expect(r.skipped).toBe(1);
    expect(r.floorsCreated).toEqual(['LB1', 'L2']);
    const ids = new Set(r.pkg.floors.map((f) => f.id));
    expect(r.pkg.features.features.every((f) => ids.has(f.properties.floorId))).toBe(true);
    expect(r.pkg.floors.find((f) => f.id === 'LB1')?.name).toEqual({ en: 'Level -1', sq: 'Kati -1', de: 'Ebene -1' });
    expect(r.pkg.features.features.find((f) => f.properties.floorId === 'L2')?.properties.name).toEqual({ en: 'Pier', sq: 'Kalata' });
    expect(r.pkg.terminals[0].floorIds).toEqual(['LB1', 'L0', 'L2']);
  });

  it('maps the floors member to existing levels and appends the zones member', () => {
    let pkg = addFloor(emptyPackage(airport), -1, { en: 'Basement' });
    pkg = { ...pkg, zones: [{ id: 'z_old', floorId: 'L0', terminalId: null, zone: 'landside', name: { en: 'Old' }, geometry: square(0, 0) }] };
    const geojson = {
      type: 'FeatureCollection',
      floors: [
        { id: 'L-1', level: -1, name: { en: 'Rail station' } },
        { id: 'L3', level: 3, code: 'G3', shortLabel: '3', name: { en: 'Gallery', de: 'Galerie' } },
        { level: 'top' },
      ],
      zones: [
        { floorId: 'L-1', zone: 'landside', geometry: square(0, 0) },
        { floorId: 'L3', zone: 'airside', name: { en: 'Pier', sq: 'Kalata', de: 'Flugsteig' }, geometry: square(0, 0) },
        { floorId: 'L3', zone: 'duty_free', geometry: square(0, 0) },
        { floorId: 'L3', zone: 'airside', geometry: { type: 'Point', coordinates: [0, 0] } },
      ],
      features: [
        { type: 'Feature', properties: { kind: 'corridor', floorId: 'L-1' }, geometry: square(0, 0) },
        { type: 'Feature', properties: { kind: 'wall', floorId: 'L3' }, geometry: { type: 'Polygon', coordinates: [square(0, 0).coordinates[0], square(0.00002, 0.00002, 0.00001).coordinates[0]] } },
        { type: 'Feature', properties: { kind: 'corridor', floorId: 'L3' }, geometry: { type: 'LineString', coordinates: [[0, 0], [0.0001, 0]] } },
        { type: 'Feature', properties: { kind: 'checkpoint_area', floorId: 'L3', category: 'passport' }, geometry: square(0, 0) },
      ],
    } as unknown as GeoJSON.FeatureCollection;
    const r = importFeatures(pkg, geojson, opts);
    expect(r.floorsCreated).toEqual(['L3']);
    expect(r.pkg.floors.find((f) => f.level === -1)?.id).toBe('LB1'); // the existing floor on that level, keeping its name
    expect(r.pkg.floors.find((f) => f.level === -1)?.name).toEqual({ en: 'Basement' });
    expect(r.pkg.floors.find((f) => f.id === 'L3')).toMatchObject({ code: 'G3', shortLabel: '3', name: { en: 'Gallery', de: 'Galerie' } });
    // a wall drawn as a polygon becomes one line per ring; a corridor needs a polygon
    expect(r.pkg.features.features.filter((f) => f.properties.kind === 'wall').map((f) => f.geometry.type)).toEqual(['LineString', 'LineString']);
    expect(r.pkg.features.features.find((f) => f.properties.kind === 'corridor')?.properties.floorId).toBe('LB1');
    expect(r.pkg.features.features.find((f) => f.properties.kind === 'checkpoint_area')?.properties.category).toBe('passport');
    expect(r.zonesImported).toBe(2);
    expect(r.pkg.zones.map((z) => z.zone)).toEqual(['landside', 'landside', 'airside']);
    expect(r.pkg.zones[1]).toMatchObject({ floorId: 'LB1', name: { en: 'Public area', sq: 'Zona publike', de: 'Öffentlicher Bereich' } });
    expect(r.pkg.zones[2].name).toEqual({ en: 'Pier', sq: 'Kalata', de: 'Flugsteig' });
    expect(r.warnings.some((w) => w.includes('no integer level'))).toBe(true);
    expect(r.warnings.some((w) => w.includes("unknown zone 'duty_free'"))).toBe(true);
    expect(r.warnings.some((w) => w.includes('a zone needs a polygon'))).toBe(true);
    expect(r.warnings.some((w) => w.includes('requires a polygon'))).toBe(true);

    const replaced = importFeatures(pkg, geojson, { ...opts, mode: 'replace' });
    expect(replaced.pkg.zones.map((z) => z.id)).not.toContain('z_old');
    expect(replaced.warnings).toContain('replace mode removed existing zones');
  });

  it('imports the converted fictional IMDF sample (the CLI output) with its floors and zones', () => {
    const file = resolve(__dirname, '../../../e2e/fixtures/aeronav-imdf-sample-fictional.geojson');
    const geojson = JSON.parse(readFileSync(file, 'utf8')) as GeoJSON.FeatureCollection;
    const r = importFeatures(emptyPackage(airport), geojson, opts);
    expect(r.skipped).toBe(0);
    expect(r.zonesImported).toBe(4);
    expect(r.floorsCreated).toEqual(['L-1', 'L1']);
    expect(r.pkg.floors.map((f) => [f.id, f.name.en])).toEqual([
      ['L-1', 'Rail station'],
      ['L0', 'Ground floor'],
      ['L1', 'Departures'],
    ]);
    expect(r.pkg.floors.find((f) => f.id === 'L1')?.name.sq).toBe('Nisjet');
    const kinds = r.pkg.features.features.reduce<Record<string, number>>((acc, f) => ({ ...acc, [f.properties.kind]: (acc[f.properties.kind] ?? 0) + 1 }), {});
    expect(kinds).toMatchObject({ building: 3, checkpoint_area: 2, corridor: 14, room: 13 });
    const report = validatePackage(r.pkg);
    expect(report.errors.filter((e) => e.rule === 'invalid_polygon')).toEqual([]);
  });
});
