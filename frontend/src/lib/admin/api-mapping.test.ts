import { describe, expect, it } from 'vitest';
import type { AdminSource, ResearchRow } from './types';
import { airportToApi, analyticsFromApi, auditFromApi, formatAuditDetails, partnerFromApi, partnerToApi, percentFromApi, priorityFromApi, priorityToApi, reportFromApi, researchFromApi, researchToApi, sourceFromApi, sourceToApi, type ApiResearchRow } from './api-mapping';

const apiResearch: ApiResearchRow = {
  airportId: 'tia', iata: 'TIA', name: 'Tirana International Airport', country: 'Albania', countryCode: 'AL', mappingStatus: 'basic_information',
  publicMapAvailable: true, osmIndoorCoverage: 'partial', mappedGates: 12, mappedFacilities: null, floorPlansAvailable: false, licensingStatus: 'blocked',
  routingReadiness: 'preliminary', dataFreshness: '2026-11-01', estimatedEffort: 'unknown', publicationStatus: null, readinessScore: null, developmentPriority: 2, notes: ' needs survey ',
};

describe('admin API mapping', () => {
  it('turns audit rows into readable entries and keeps unknown actors empty', () => {
    const entry = auditFromApi({ id: 'a1', userId: 'u1', userEmail: 'admin@aeronav.local', action: 'map.publish', targetType: 'map_version', targetId: 'v1', details: { version: '1.0.1', nested: { a: 1 } }, createdAt: '2026-12-07T10:00:00Z' });
    expect(entry).toEqual({ id: 'a1', at: '2026-12-07T10:00:00Z', actor: 'admin@aeronav.local', action: 'map.publish', target: 'map_version v1', details: 'version=1.0.1, nested={"a":1}' });
    expect(auditFromApi({ id: 'a2', userId: null, action: 'seed', targetType: 'airport', targetId: null, details: {}, createdAt: 'x' })).toMatchObject({ actor: '', target: 'airport', details: null });
    expect(formatAuditDetails('plain')).toBe('plain');
    expect(formatAuditDetails(null)).toBeNull();
  });

  it('maps research rows both ways without inventing values', () => {
    const row = researchFromApi(apiResearch, { size: 'medium' });
    expect(row).toMatchObject({ size: 'medium', publicMap: 'yes', osmIndoor: 'partial', mappedGates: 12, mappedFacilities: null, floorPlans: 'unavailable', licensing: 'restricted', routingReadiness: 'partial', freshness: '2026-11-01', effort: null, publicationStatus: 'basic_information', readinessScore: null, priority: 'high' });
    expect(researchToApi(row)).toEqual({ publicMapAvailable: true, osmIndoorCoverage: 'partial', mappedGates: 12, mappedFacilities: null, floorPlansAvailable: false, licensingStatus: 'blocked', routingReadiness: 'preliminary', dataFreshness: '2026-11-01', estimatedEffort: null, developmentPriority: 1, notes: 'needs survey' });
    const unknown = researchFromApi({ ...apiResearch, publicMapAvailable: null, osmIndoorCoverage: 'unknown', floorPlansAvailable: null, licensingStatus: 'not_applicable', routingReadiness: 'unknown', developmentPriority: null, notes: null }, null);
    expect(unknown).toMatchObject({ size: null, publicMap: null, osmIndoor: null, floorPlans: null, licensing: null, routingReadiness: null, priority: null, notes: null });
    expect(researchFromApi({ ...apiResearch, mappingStatus: 'fully_mapped_verified', publicationStatus: 'published' }).publicationStatus).toBe('fully_mapped_verified');
    expect(researchToApi(unknown)).toMatchObject({ publicMapAvailable: null, osmIndoorCoverage: null, floorPlansAvailable: null, licensingStatus: null, routingReadiness: null, developmentPriority: null, notes: null });
    expect([priorityFromApi(1), priorityFromApi(3), priorityFromApi(5), priorityFromApi(null)]).toEqual(['high', 'medium', 'low', null]);
    expect([priorityToApi('high'), priorityToApi('medium'), priorityToApi('low'), priorityToApi(null)]).toEqual([1, 3, 5, null]);
  });

  it('marks counters the backend does not record as not tracked instead of zero', () => {
    const summary = analyticsFromApi({ dataMode: 'demo', routes: { computed: 4, byLocale: { en: 3, sq: 1, unknown: 2 } } });
    expect(summary).toEqual({ dataMode: 'live', searches: null, routes: 4, downloads: null, languages: { en: 3, sq: 1 }, categories: null });
    expect(analyticsFromApi({})).toMatchObject({ routes: 0, languages: {} });
  });

  it('maps community reports with the IATA code and the last review note', () => {
    const report = reportFromApi({ id: 'r1', airportId: 'demo', iata: 'DMO', type: 'wrong_directions', description: 'Arrow points the wrong way.', targetType: 'gate', targetId: 'gate_A3', locale: 'sq', status: 'needs_info', createdAt: '2026-12-07T09:00:00Z', reviews: [{ decision: 'in_review', notes: 'first', createdAt: 'a' }, { decision: 'needs_info', notes: 'Which floor?', createdAt: 'b' }] });
    expect(report).toMatchObject({ iata: 'DMO', targetId: 'gate_A3', status: 'needs_info', notes: 'Which floor?' });
    expect(reportFromApi({ id: 'r2', airportId: 'prn', type: 'other', description: 'x', targetType: 'other', targetId: null, locale: 'en', status: 'queued', createdAt: 'c' })).toMatchObject({ iata: 'PRN', targetId: null, notes: null });
  });

  it('maps partners, keeping non-e-mail contacts in notes and translating statuses', () => {
    expect(partnerFromApi({ id: 'p1', airportId: 'demo', organisation: 'Demo Airport Ltd', contactEmail: 'ops@example.org', status: 'negotiating' }, 'airport')).toEqual({ id: 'p1', type: 'airport', name: 'Demo Airport Ltd', contact: 'ops@example.org', status: 'prospect', sponsoredListings: 0, airportId: 'demo' });
    expect(partnerFromApi({ id: 'p2', organisation: 'Coffee Co', contactEmail: null, status: 'ended', notes: '+355 4 000 0000' }, 'commercial')).toMatchObject({ type: 'commercial', contact: '+355 4 000 0000', status: 'inactive', airportId: null });
    expect(partnerToApi({ type: 'airport', airportId: 'demo', name: ' Demo Airport Ltd ', contact: 'ops@example.org', status: 'inactive', sponsoredListings: 0 })).toEqual({ airportId: 'demo', organisation: 'Demo Airport Ltd', contactEmail: 'ops@example.org', status: 'ended', notes: null });
    expect(partnerToApi({ type: 'commercial', name: 'Coffee Co', contact: '+355 4 000 0000', status: 'active', sponsoredListings: 2 })).toEqual({ organisation: 'Coffee Co', contactEmail: null, status: 'active', notes: '+355 4 000 0000' });
  });

  it('converts source accuracy between text and percentages', () => {
    expect([percentFromApi('80%'), percentFromApi(' 72.6 '), percentFromApi('high'), percentFromApi(null), percentFromApi(140)]).toEqual([80, 73, null, null, 100]);
    const source: AdminSource = { id: 's1', name: 'Survey', url: null, license: 'CC0-1.0', commercialUse: true, redistribution: true, modification: true, attributionRequired: false, attributionText: null, acquiredAt: '2026-01-01', verifiedAt: null, coverage: null, notes: null, approvalStatus: 'approved', completeness: 90, accuracy: 85, approvedBy: 'me', approvedAt: 'x' };
    const wire = sourceToApi(source);
    expect(wire).toMatchObject({ name: 'Survey', accuracy: '85%', completeness: 90, approvalStatus: 'approved' });
    expect(wire).not.toHaveProperty('id');
    expect(wire).not.toHaveProperty('approvedBy');
    expect(sourceFromApi({ ...source, ref: 'src_survey', accuracy: '85%', approvedBy: undefined })).toMatchObject({ accuracy: 85, approvedBy: null });
  });

  it('sends airport coordinates as latitude/longitude and omits an empty id', () => {
    const body = airportToApi({ id: '', iata: 'ZZZ', alternateIata: [], icao: null, name: 'Probe', localName: null, city: 'Probe', country: 'Probeland', countryCode: 'ZZ', coordinates: [19.7, 41.4], timezone: 'UTC', website: null, terminals: [], mappingStatus: 'basic_information', navigationAvailable: false, fictional: true, operatingStatus: 'unverified', size: null, mapVersion: null, lastVerifiedAt: null });
    expect(body).toMatchObject({ longitude: 19.7, latitude: 41.4 });
    expect(body.id).toBeUndefined();
  });

  it('keeps the research row type stable for the screen', () => {
    const row: ResearchRow = researchFromApi(apiResearch);
    expect(row.airportId).toBe('tia');
  });
});
