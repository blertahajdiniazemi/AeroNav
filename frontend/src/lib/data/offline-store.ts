import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { MapPackage } from '@/lib/map-package/types';

export interface StoredPackageMeta {
  iata: string;
  name: string;
  version: string;
  downloadedAt: string;
  sizeBytes: number;
}

interface AeroNavDB extends DBSchema {
  packages: { key: string; value: { meta: StoredPackageMeta; pkg: MapPackage } };
}

let dbPromise: Promise<IDBPDatabase<AeroNavDB>> | null = null;

function db(): Promise<IDBPDatabase<AeroNavDB>> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = openDB<AeroNavDB>('aeronav', 1, {
      upgrade(d) {
        d.createObjectStore('packages', { keyPath: 'meta.iata' });
      },
    }).catch((e) => {
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}

/** Versioned offline map packages stored in IndexedDB (gracefully absent where IndexedDB is unavailable). */
export const offlineStore = {
  async list(): Promise<StoredPackageMeta[]> {
    try {
      const d = await db();
      if (!d) return [];
      return (await d.getAll('packages')).map((x) => x.meta);
    } catch {
      return [];
    }
  },
  async get(iata: string): Promise<MapPackage | null> {
    try {
      const d = await db();
      if (!d) return null;
      return (await d.get('packages', iata.toUpperCase()))?.pkg ?? null;
    } catch {
      return null;
    }
  },
  async save(pkg: MapPackage): Promise<StoredPackageMeta | null> {
    try {
      const d = await db();
      if (!d) return null;
      const meta: StoredPackageMeta = {
        iata: pkg.airport.iata.toUpperCase(),
        name: pkg.airport.name,
        version: pkg.version.version,
        downloadedAt: new Date().toISOString(),
        sizeBytes: new Blob([JSON.stringify(pkg)]).size,
      };
      await d.put('packages', { meta, pkg });
      return meta;
    } catch {
      return null;
    }
  },
  async remove(iata: string): Promise<void> {
    try {
      const d = await db();
      if (!d) return;
      await d.delete('packages', iata.toUpperCase());
    } catch {
      /* ignore */
    }
  },
};
