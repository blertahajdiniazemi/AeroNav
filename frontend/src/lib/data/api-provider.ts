import type { AirportRecord, MapPackage } from '@/lib/map-package/types';
import { offlineStore } from './offline-store';
import { coverageOf, type AirportDataProvider, type Coverage } from './provider';
import { staticProvider } from './static-provider';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function apiFetch<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base}${path}`, { ...init, headers: { Accept: 'application/json', ...(init?.headers ?? {}) } });
  if (!res.ok) {
    let code = 'generic';
    let message = res.statusText;
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string } };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, code, message);
  }
  return (await res.json()) as T;
}

const memo = new Map<string, Promise<unknown>>();
function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  let p = memo.get(key) as Promise<T> | undefined;
  if (!p) {
    p = fn().catch((e) => {
      memo.delete(key);
      throw e;
    });
    memo.set(key, p);
  }
  return p;
}

/**
 * Backend-backed provider. Every call degrades gracefully: when the API is unreachable the
 * downloaded offline packages and the bundled registry keep the application functional.
 */
export function createApiProvider(baseUrl: string): AirportDataProvider {
  const base = baseUrl.replace(/\/$/, '') + '/api/v1';
  return {
    mode: 'api',
    async listAirports() {
      try {
        return await once('airports', () => apiFetch<AirportRecord[]>(base, '/airports'));
      } catch {
        return staticProvider.listAirports();
      }
    },
    async getAirport(iata) {
      try {
        return await once(`airport:${iata}`, () => apiFetch<AirportRecord>(base, `/airports/${encodeURIComponent(iata)}`));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        return staticProvider.getAirport(iata);
      }
    },
    async getMapPackage(iata) {
      try {
        return await once(`map:${iata}`, () => apiFetch<MapPackage>(base, `/airports/${encodeURIComponent(iata)}/map`));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        return (await offlineStore.get(iata)) ?? staticProvider.getMapPackage(iata);
      }
    },
    async getCoverage(iata): Promise<Coverage | null> {
      try {
        return await apiFetch<Coverage>(base, `/airports/${encodeURIComponent(iata)}/coverage`);
      } catch {
        const rec = await this.getAirport(iata);
        return rec ? coverageOf(await this.getMapPackage(iata), rec) : null;
      }
    },
    async downloadPackage(iata) {
      try {
        return await apiFetch<MapPackage>(base, `/maps/download?iata=${encodeURIComponent(iata)}`);
      } catch {
        return this.getMapPackage(iata);
      }
    },
  };
}
