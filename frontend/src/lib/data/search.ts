import type { AirportRecord } from '@/lib/map-package/types';
import { searchAliases } from './registry';

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss');

/**
 * Multilingual airport search: official names, local names, city, country, IATA/ICAO codes and the
 * Albanian/English/German aliases in `data/airports/search-aliases.json`.
 * Diacritics are folded so "Mynih", "München" and "munchen" all find MUC.
 */
export function searchAirports(airports: AirportRecord[], query: string, limit = 20): AirportRecord[] {
  const q = fold(query.trim());
  if (!q) return airports.slice(0, limit);
  const terms = q.split(/\s+/).filter(Boolean);
  const scored: { a: AirportRecord; score: number }[] = [];
  for (const a of airports) {
    const codes = [a.iata, ...(a.alternateIata ?? []), a.icao ?? ''].map(fold);
    const haystacks = [a.name, a.localName ?? '', a.city, a.country, ...(searchAliases[a.iata] ?? [])].map(fold);
    let score = 0;
    for (const t of terms) {
      let best = 0;
      if (codes.includes(t)) best = 100;
      else if (codes.some((c) => c.startsWith(t))) best = 60;
      for (const h of haystacks) {
        if (h === t) best = Math.max(best, 90);
        else if (h.startsWith(t)) best = Math.max(best, 70);
        else if (h.split(/[\s\-–/]+/).some((w) => w.startsWith(t))) best = Math.max(best, 55);
        else if (h.includes(t)) best = Math.max(best, 35);
      }
      if (best === 0) {
        score = 0;
        break;
      }
      score += best;
    }
    if (score > 0) scored.push({ a, score });
  }
  scored.sort((x, y) => y.score - x.score || x.a.name.localeCompare(y.a.name));
  return scored.slice(0, limit).map((s) => s.a);
}

/** Great-circle distance in km between two airports or coordinates. */
export function distanceKm(a: [number, number], b: [number, number]): number {
  const R = 6371;
  const dLat = ((b[1] - a[1]) * Math.PI) / 180;
  const dLon = ((b[0] - a[0]) * Math.PI) / 180;
  const la1 = (a[1] * Math.PI) / 180;
  const la2 = (b[1] * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
