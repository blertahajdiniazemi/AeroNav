import type { LonLat } from '@/lib/map-package/types';

export const M_PER_DEG_LAT = 110_574;
export const M_PER_DEG_LON = 111_320;
const R = 6_371_008.8;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Great-circle distance in metres. */
export function haversine(a: LonLat, b: LonLat): number {
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const la1 = toRad(a[1]);
  const la2 = toRad(b[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Local planar offset (metres east, metres north) from a to b. */
export function planarDelta(a: LonLat, b: LonLat): [number, number] {
  const lat = toRad((a[1] + b[1]) / 2);
  return [(b[0] - a[0]) * Math.cos(lat) * M_PER_DEG_LON, (b[1] - a[1]) * M_PER_DEG_LAT];
}

/** Compass heading in degrees, clockwise from north, in [0, 360). */
export function heading(a: LonLat, b: LonLat): number {
  const [dx, dy] = planarDelta(a, b);
  const deg = (Math.atan2(dx, dy) * 180) / Math.PI;
  return (deg + 360) % 360;
}

/** Normalize an angle difference into (-180, 180]. Positive = clockwise = right turn. */
export function normalizeAngle(a: number): number {
  let x = ((a + 180) % 360 + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
}

export function turnAngle(prevHeading: number, nextHeading: number): number {
  return normalizeAngle(nextHeading - prevHeading);
}

/** Planar distance in metres using the local equirectangular approximation. */
export function planarDistance(a: LonLat, b: LonLat): number {
  const [dx, dy] = planarDelta(a, b);
  return Math.hypot(dx, dy);
}

/** 2D segment intersection test (proper crossing, excludes shared endpoints / touching). */
export function segmentsCross(p1: LonLat, p2: LonLat, q1: LonLat, q2: LonLat): boolean {
  const d = (a: LonLat, b: LonLat, c: LonLat) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = d(q1, q2, p1);
  const d2 = d(q1, q2, p2);
  const d3 = d(p1, p2, q1);
  const d4 = d(p1, p2, q2);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** Ray casting point-in-polygon for a GeoJSON polygon ring (exterior only). */
export function pointInRing(pt: LonLat, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(pt: LonLat, geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon): boolean {
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  for (const poly of polys) {
    if (!pointInRing(pt, poly[0])) continue;
    let inHole = false;
    for (let k = 1; k < poly.length; k++) if (pointInRing(pt, poly[k])) inHole = true;
    if (!inHole) return true;
  }
  return false;
}

export function bboxOf(coords: LonLat[]): [LonLat, LonLat] {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of coords) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [
    [minX, minY],
    [maxX, maxY],
  ];
}

/** Metres per degree of longitude at a latitude (equirectangular approximation, fine at building scale). */
export function metresPerDegreeLon(lat: number): number {
  return 111320 * Math.cos((lat * Math.PI) / 180);
}

/** Moves a point by `dx` metres east and `dy` metres north. */
export function offsetMetres(p: LonLat, dx: number, dy: number): LonLat {
  return [p[0] + dx / metresPerDegreeLon(p[1]), p[1] + dy / M_PER_DEG_LAT];
}

/**
 * Corner coordinates (top-left, top-right, bottom-right, bottom-left) of an image `widthM` metres wide with the given
 * height/width `aspect`, centred on `center` and rotated clockwise by `rotationDeg`. Used for reference-image overlays.
 */
export function imageCorners(center: LonLat, widthM: number, aspect: number, rotationDeg: number): [LonLat, LonLat, LonLat, LonLat] {
  const w = widthM / 2;
  const h = w * aspect;
  const th = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(th);
  const sin = Math.sin(th);
  const pt = (x: number, y: number): LonLat => offsetMetres(center, x * cos + y * sin, -x * sin + y * cos);
  return [pt(-w, h), pt(w, h), pt(w, -h), pt(-w, -h)];
}
