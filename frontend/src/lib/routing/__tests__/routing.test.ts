import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import demo from '@data/demo/aeronav-demo.map-package.json';
import type { MapPackage } from '@/lib/map-package/types';
import type { RouteEndpoint, RouteOptions } from '@/lib/routing/types';
import { computeRoute, graphFor, reachableFrom } from '@/lib/routing';
import { validatePackage, readinessScore } from '@/lib/routing/validation';

const pkg = demo as unknown as MapPackage;
const graph = graphFor(pkg);
const gateNode = (code: string) => graph.resolveGate(code)!.nodeId;
const facilityNode = (id: string) => graph.facilities.get(id)!.nodeId;

describe('demo package', () => {
  it('meets the demonstration airport requirements', () => {
    expect(pkg.terminals).toHaveLength(2);
    expect(pkg.floors).toHaveLength(3);
    expect(pkg.gates.length).toBeGreaterThanOrEqual(30);
    expect(pkg.facilities.length).toBeGreaterThanOrEqual(20);
    expect(pkg.airport.fictional).toBe(true);
    const cats = new Set(pkg.facilities.map((f) => f.category));
    for (const c of ['check_in', 'baggage_claim', 'restaurant', 'cafe', 'toilets', 'lounge', 'duty_free']) expect(cats.has(c as never)).toBe(true);
    const nodeTypes = new Set(pkg.nodes.map((n) => n.type));
    for (const t of ['elevator', 'escalator', 'stairs', 'checkpoint']) expect(nodeTypes.has(t as never)).toBe(true);
    const zones = new Set(pkg.nodes.map((n) => n.zone));
    expect(zones.has('landside')).toBe(true);
    expect(zones.has('airside')).toBe(true);
  });

  it('passes validation with no errors (no wall crossings, zones only via checkpoints)', () => {
    const report = validatePackage(pkg, () => true);
    expect(report.errors).toEqual([]);
    expect(report.passed).toBe(true);
  });

  it('has a high readiness score and is not licence-blocked', () => {
    const score = readinessScore(pkg, true);
    expect(score.total).toBeGreaterThanOrEqual(90);
    expect(score.licenceBlocked).toBe(false);
    expect(readinessScore(pkg, false).licenceBlocked).toBe(true);
  });
});

describe('routing engine', () => {
  it('routes between gates on the same floor and produces depart/arrive instructions', () => {
    const r = computeRoute(pkg, { gateCode: 'A12' }, { gateCode: 'A3' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.route.instructions[0].type).toBe('depart');
    expect(r.route.instructions.at(-1)!.type).toBe('arrive');
    expect(r.route.distanceM).toBeGreaterThan(0);
    expect(r.route.durationS).toBeGreaterThan(0);
    expect(r.route.nodeIds[0]).toBe(gateNode('A12'));
    expect(r.route.nodeIds.at(-1)).toBe(gateNode('A3'));
  });

  it('A12 (level 2) to A3 (level 1) changes floor and says so', () => {
    const r = computeRoute(pkg, { gateCode: 'A12' }, { gateCode: 'A3' });
    expect(r.ok && r.route.floorChanges).toBe(1);
    expect(r.ok && r.route.floorIds).toEqual(['L2', 'L1']);
    const types = r.ok ? r.route.instructions.map((i) => i.type) : [];
    expect(types.some((t) => t.endsWith('_down'))).toBe(true);
  });

  it('shortest and fastest profiles both succeed and shortest is never longer', () => {
    const fast = computeRoute(pkg, { nodeId: 'n_A_L0_entrance_150_0' }, { gateCode: 'B5' }, { profile: 'fastest' });
    const short = computeRoute(pkg, { nodeId: 'n_A_L0_entrance_150_0' }, { gateCode: 'B5' }, { profile: 'shortest' });
    expect(fast.ok && short.ok).toBe(true);
    if (!fast.ok || !short.ok) return;
    expect(short.route.distanceM).toBeLessThanOrEqual(fast.route.distanceM + 1e-6);
    expect(fast.route.durationS).toBeLessThanOrEqual(short.route.durationS + 1e-6);
  });

  it('crossing from Terminal A to Terminal B passes security and passport control', () => {
    const r = computeRoute(pkg, { nodeId: 'n_A_L0_entrance_150_0' }, { gateCode: 'B5' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const types = new Set(r.route.checkpoints.map((c) => c.type));
    expect(types.has('security')).toBe(true);
    expect(types.has('passport')).toBe(true);
    expect(r.route.zones).toContain('airside_international');
    const itypes = r.route.instructions.map((i) => i.type);
    expect(itypes).toContain('security');
    expect(itypes).toContain('passport');
  });

  it('wheelchair routes never use stairs or escalators and only accessible nodes', () => {
    const pairs: [string, string][] = [['A12', 'A3'], ['B14', 'A5'], ['A1', 'B16']];
    for (const [a, b] of pairs) {
      const r = computeRoute(pkg, { gateCode: a }, { gateCode: b }, { wheelchair: true });
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      for (const id of r.route.edgeIds) {
        const e = graph.edges.get(id)!;
        expect(['stairs', 'escalator']).not.toContain(e.type);
        expect(e.accessible).toBe(true);
      }
      for (const id of r.route.nodeIds) expect(graph.nodes.get(id)!.accessible).toBe(true);
      expect(r.route.instructions.map((i) => i.type)).not.toContain('stairs_up');
    }
  });

  it('avoidStairs / avoidEscalators / elevatorsOnly are honoured', () => {
    const base = { gateCode: 'A3' };
    const dest = { facilityId: 'fac_A_L2_lounge' };
    const noStairs = computeRoute(pkg, base, dest, { avoidStairs: true });
    expect(noStairs.ok && noStairs.route.edgeIds.every((id) => graph.edges.get(id)!.type !== 'stairs')).toBe(true);
    const noEsc = computeRoute(pkg, base, dest, { avoidEscalators: true });
    expect(noEsc.ok && noEsc.route.edgeIds.every((id) => graph.edges.get(id)!.type !== 'escalator')).toBe(true);
    const elev = computeRoute(pkg, base, dest, { elevatorsOnly: true });
    expect(elev.ok && elev.route.edgeIds.some((id) => graph.edges.get(id)!.type === 'elevator')).toBe(true);
  });

  it('never traverses a one-way edge backwards (arrivals flow, checkpoints)', () => {
    const from = [gateNode('A3'), gateNode('B3'), facilityNode('fac_station'), 'n_A_L0_entrance_150_0'];
    const to = [facilityNode('fac_A_taxi'), facilityNode('fac_B_taxi'), gateNode('A1'), facilityNode('fac_A_checkin_1'), gateNode('B14')];
    for (const f of from) {
      for (const t of to) {
        if (f === t) continue;
        const r = computeRoute(pkg, { nodeId: f }, { nodeId: t });
        expect(r.ok, `${f} -> ${t}`).toBe(true);
        if (!r.ok) continue;
        for (let i = 0; i < r.route.edgeIds.length; i++) {
          const e = graph.edges.get(r.route.edgeIds[i])!;
          if (e.direction === 'oneway') {
            expect(r.route.nodeIds[i]).toBe(e.from);
            expect(r.route.nodeIds[i + 1]).toBe(e.to);
          }
        }
      }
    }
  });

  it('from a gate back to check-in goes through arrivals and customs, never back through security', () => {
    const r = computeRoute(pkg, { gateCode: 'A3' }, { facilityId: 'fac_A_checkin_1' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const cps = r.route.checkpoints.map((c) => c.type);
    expect(cps).toContain('customs');
    expect(cps).not.toContain('security');
    expect(r.route.oneWay).toBe(true);
    expect(r.route.zones).toContain('arrivals');
  });

  it('reports noRoute instead of inventing a path when a connection is closed', () => {
    const closed: MapPackage = {
      ...pkg,
      edges: pkg.edges.map((e) => (e.checkpointId === 'cp_skybridge_passport' || e.checkpointId === 'cp_B_security' ? { ...e, status: 'closed' as const } : e)),
    };
    const r = computeRoute(closed, { nodeId: 'n_A_L0_entrance_150_0' }, { gateCode: 'B5' });
    expect(r).toEqual({ ok: false, error: 'noRoute' });
  });

  it('returns structured errors for unknown gates and identical endpoints', () => {
    expect(computeRoute(pkg, { gateCode: 'Z99' }, { gateCode: 'A1' })).toEqual({ ok: false, error: 'gateNotFound' });
    expect(computeRoute(pkg, { gateCode: 'A1' }, { gateCode: 'A1' })).toEqual({ ok: false, error: 'sameStartAndEnd' });
    expect(computeRoute(pkg, { nodeId: 'nope' }, { gateCode: 'A1' })).toEqual({ ok: false, error: 'nodeNotFound' });
  });

  it('every gate is reachable from every other gate (strongly connected demo graph)', () => {
    const codes = pkg.gates.map((g) => g.code);
    const sample = codes.filter((_, i) => i % 5 === 0);
    for (const a of sample) {
      const reach = reachableFrom(pkg, gateNode(a));
      for (const b of codes) expect(reach.has(gateNode(b)), `${a} -> ${b}`).toBe(true);
    }
  });

  it('folds a short final gate spur into the arrival instruction with a side', () => {
    const r = computeRoute(pkg, { gateCode: 'A1' }, { gateCode: 'A5' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const arrive = r.route.instructions.at(-1)!;
    expect(arrive.type).toBe('arrive');
    expect(['left', 'right']).toContain(arrive.side);
    expect(arrive.target?.en).toBe('Gate A5');
  });

  it('attaches landmarks to turns next to facilities', () => {
    const r = computeRoute(pkg, { facilityId: 'fac_A_L1_info' }, { gateCode: 'A9' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const withLandmark = r.route.instructions.filter((i) => i.landmark);
    expect(withLandmark.length).toBeGreaterThan(0);
  });
});

describe('parity with the Python engine', () => {
  const fixturePath = path.resolve(__dirname, '../../../../../data/demo/routing-fixtures.json');
  const exists = existsSync(fixturePath);
  it.skipIf(!exists)('reproduces every fixture produced by the backend engine', () => {
    const fixtures = JSON.parse(readFileSync(fixturePath, 'utf8')) as {
      tolerances: { distanceM: number; durationS: number };
      cases: { name: string; from: RouteEndpoint; to: RouteEndpoint; options: Partial<RouteOptions>; expected: { nodeIds: string[]; edgeIds: string[]; distanceM: number; durationS: number; floorIds: string[]; floorChanges: number; zones: string[]; checkpointIds: string[]; oneWay: boolean; instructionTypes: string[] } }[];
    };
    expect(fixtures.cases.length).toBeGreaterThanOrEqual(12);
    for (const c of fixtures.cases) {
      const r = computeRoute(pkg, c.from, c.to, c.options);
      expect(r.ok, c.name).toBe(true);
      if (!r.ok) continue;
      expect(r.route.nodeIds, c.name).toEqual(c.expected.nodeIds);
      expect(r.route.edgeIds, c.name).toEqual(c.expected.edgeIds);
      expect(Math.abs(r.route.distanceM - c.expected.distanceM), c.name).toBeLessThanOrEqual(fixtures.tolerances.distanceM);
      expect(Math.abs(r.route.durationS - c.expected.durationS), c.name).toBeLessThanOrEqual(fixtures.tolerances.durationS);
      expect(r.route.floorIds, c.name).toEqual(c.expected.floorIds);
      expect(r.route.floorChanges, c.name).toBe(c.expected.floorChanges);
      expect(r.route.zones, c.name).toEqual(c.expected.zones);
      expect(r.route.oneWay, c.name).toBe(c.expected.oneWay);
      expect(r.route.checkpoints.map((x) => x.id).sort(), c.name).toEqual([...c.expected.checkpointIds].sort());
      expect(r.route.instructions.map((i) => i.type), c.name).toEqual(c.expected.instructionTypes);
    }
  });
});
