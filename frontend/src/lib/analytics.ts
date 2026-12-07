/**
 * Privacy-preserving, local-only counters. Nothing leaves the device unless the user opted in and
 * a backend is configured; the admin "analytics" view in demo mode reads these session counters and
 * labels them as demonstration data.
 */
import { useEffect, useRef } from 'react';

const counters = { searches: 0, routes: 0, downloads: 0, languages: {} as Record<string, number>, categories: {} as Record<string, number> };

export const analytics = {
  searched() {
    counters.searches++;
  },
  routed(locale: string) {
    counters.routes++;
    counters.languages[locale] = (counters.languages[locale] ?? 0) + 1;
  },
  downloaded() {
    counters.downloads++;
  },
  category(c: string) {
    counters.categories[c] = (counters.categories[c] ?? 0) + 1;
  },
  snapshot() {
    return { ...counters, languages: { ...counters.languages }, categories: { ...counters.categories } };
  },
};

/** Counts one search per query session (first time the query reaches two characters). */
export function useSearchCounter(query: string) {
  const counted = useRef(false);
  useEffect(() => {
    const active = query.trim().length >= 2;
    if (active && !counted.current) {
      counted.current = true;
      analytics.searched();
    }
    if (!active) counted.current = false;
  }, [query]);
}
