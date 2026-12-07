import { describe, expect, it } from 'vitest';
import { airportMapSources } from '@/lib/data/registry';
import { mapSourcesFromEntry } from './api-mapping';

describe('mapSourcesFromEntry', () => {
  it('keeps https links, normalises enums and drops e-mail-free but invalid values', () => {
    const summary = mapSourcesFromEntry({
      checkedAt: '2026-12-07',
      confidence: 'certain',
      operator: 'Operator Ltd',
      officialMaps: [
        { url: 'https://example.test/map.pdf', title: 'Terminal map', format: 'pdf', terminals: 'T1', levels: null, notes: 'x' },
        { url: 'http://insecure.test/map', format: 'pdf' },
        { url: 'https://example.test/other', format: 'hologram' },
      ],
      termsOfUse: { url: 'https://example.test/terms', quote: 'All rights reserved.', reuse: 'forbidden' },
      thirdPartyMapProvider: 'Mapper Inc',
      openData: [{ url: 'https://data.example.test/set', title: 'Buildings', licence: 'CC BY 4.0', format: 'GeoJSON' }],
      wikimediaCommons: [{ url: 'https://commons.wikimedia.org/wiki/File:X.svg', title: 'X', licence: 'CC BY-SA 4.0' }],
      osmNotes: { url: 'https://wiki.openstreetmap.org/wiki/X', summary: 'nothing indoors yet' },
      partnerContactPage: 'https://example.test/press',
    });
    expect(summary).not.toBeNull();
    expect(summary?.confidence).toBeNull();
    expect(summary?.officialMaps.map((m) => [m.url, m.format])).toEqual([
      ['https://example.test/map.pdf', 'pdf'],
      ['https://example.test/other', 'other'],
    ]);
    expect(summary?.terms?.reuse).toBe('forbidden');
    expect(summary?.openData[0].licence).toBe('CC BY 4.0');
    expect(summary?.commons[0].title).toBe('X');
    expect(summary?.osmNote?.summary).toBe('nothing indoors yet');
    expect(summary?.partnerContactPage).toBe('https://example.test/press');
    expect(mapSourcesFromEntry(null)).toBeNull();
  });

  it('exposes the committed catalogue with valid entries only', () => {
    const entries = Object.entries(airportMapSources);
    expect(entries.length).toBeGreaterThan(0);
    for (const [iata, entry] of entries) {
      const summary = mapSourcesFromEntry(entry);
      expect(summary, iata).not.toBeNull();
      expect(summary?.checkedAt, iata).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const m of summary?.officialMaps ?? []) expect(m.url, iata).toMatch(/^https:\/\//);
    }
  });
});
