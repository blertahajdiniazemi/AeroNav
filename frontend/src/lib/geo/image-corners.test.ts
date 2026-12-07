import { describe, expect, it } from 'vitest';
import { haversine, imageCorners, offsetMetres } from './index';

describe('imageCorners', () => {
  it('spans the requested width and keeps the aspect ratio', () => {
    const [tl, tr, br, bl] = imageCorners([21.03, 42.57], 100, 0.5, 0);
    expect(haversine(tl, tr)).toBeCloseTo(100, 0);
    expect(haversine(tl, bl)).toBeCloseTo(50, 0);
    expect(tl[1]).toBeGreaterThan(bl[1]);
    expect(tr[0]).toBeGreaterThan(tl[0]);
    expect(br[0]).toBeCloseTo(tr[0], 9);
  });

  it('rotates clockwise around the centre', () => {
    const [tl, tr] = imageCorners([0, 0], 100, 0.5, 90);
    // after a quarter turn clockwise the former top edge runs north to south on the east side
    expect(tl[0]).toBeCloseTo(tr[0], 9);
    expect(tl[1]).toBeGreaterThan(tr[1]);
    expect(tl[0]).toBeGreaterThan(0);
  });

  it('offsets points in metres', () => {
    const p = offsetMetres([0, 0], 100, -50);
    expect(haversine([0, 0], [p[0], 0])).toBeCloseTo(100, 0);
    expect(haversine([0, 0], [0, p[1]])).toBeCloseTo(50, 0);
    expect(p[1]).toBeLessThan(0);
  });
});
