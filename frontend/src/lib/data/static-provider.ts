import type { AirportRecord, MapPackage } from '@/lib/map-package/types';
import demoPackage from '../../../../data/demo/aeronav-demo.map-package.json';
import { registryAirports } from './registry';
import { offlineStore } from './offline-store';
import { coverageOf, type AirportDataProvider, type Coverage } from './provider';

const demo = demoPackage as unknown as MapPackage;

const all: AirportRecord[] = [demo.airport, ...registryAirports];

function find(iata: string): AirportRecord | null {
  const code = iata.trim().toUpperCase();
  return all.find((a) => a.iata === code || a.alternateIata.includes(code) || a.id.toUpperCase() === code) ?? null;
}

/** Bundled data: the fictional demo airport (fully mapped) and the verified registry (basic information). */
export const staticProvider: AirportDataProvider = {
  mode: 'static',
  async listAirports() {
    return all;
  },
  async getAirport(iata) {
    return find(iata);
  },
  async getMapPackage(iata) {
    const rec = find(iata);
    if (!rec) return null;
    if (rec.iata === demo.airport.iata) return demo;
    return (await offlineStore.get(rec.iata)) ?? null;
  },
  async getCoverage(iata): Promise<Coverage | null> {
    const rec = find(iata);
    if (!rec) return null;
    return coverageOf(await this.getMapPackage(iata), rec);
  },
  async downloadPackage(iata) {
    return this.getMapPackage(iata);
  },
};

export { demo as demoPackage };
