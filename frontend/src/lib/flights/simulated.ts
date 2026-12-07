import type { MapPackage } from '@/lib/map-package/types';
import type { Flight, FlightProvider } from './types';

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic simulated flights for the fictional demonstration airport only. Every result is
 * flagged `live: false` / provider `simulated`; the UI shows a visible "simulated" notice.
 * For real airports this provider returns null: AeroNav never fabricates live aviation data.
 */
export function createSimulatedProvider(getPackage: (iata: string) => Promise<MapPackage | null>): FlightProvider {
  return {
    id: 'simulated',
    live: false,
    async find(flightNumber, date, iata) {
      const pkg = await getPackage(iata);
      if (!pkg || !pkg.airport.fictional) return null;
      const fn = flightNumber.replace(/\s+/g, '').toUpperCase();
      if (!/^[A-Z0-9]{2}\d{1,4}$/.test(fn)) return null;
      const h = hash(`${fn}:${date}:${iata}`);
      const gates = pkg.gates.filter((g) => g.status !== 'closed');
      const gate = gates[h % gates.length];
      const terminal = pkg.terminals.find((t) => t.id === gate.terminalId);
      const base = new Date(`${date}T00:00:00`);
      const minutes = 6 * 60 + (h % (14 * 60));
      const dep = new Date(base.getTime() + minutes * 60000);
      const delayed = h % 7 === 0;
      const est = delayed ? new Date(dep.getTime() + (20 + (h % 40)) * 60000) : dep;
      const boarding = new Date(est.getTime() - 35 * 60000);
      const gateChanged = h % 11 === 0;
      const prev = gateChanged ? gates[(h + 3) % gates.length] : null;
      const destinations = ['TIA', 'PRN', 'VIE', 'ZRH', 'MUC', 'FRA', 'LHR', 'IST', 'CDG', 'AMS'];
      return {
        flightNumber: `${fn.slice(0, 2)} ${fn.slice(2)}`,
        airline: `${fn.slice(0, 2)} (demo airline)`,
        date,
        origin: pkg.airport.iata,
        destination: destinations[h % destinations.length],
        scheduledDeparture: dep.toISOString(),
        estimatedDeparture: est.toISOString(),
        boardingTime: boarding.toISOString(),
        status: delayed ? 'delayed' : gateChanged ? 'gate_changed' : 'scheduled',
        terminal: terminal?.code ?? null,
        gate: gate.code,
        previousGate: prev && prev.code !== gate.code ? prev.code : null,
        provider: 'simulated',
        live: false,
        updatedAt: new Date().toISOString(),
      };
    },
  };
}

export type BoardingAdvice = { level: 'sufficient' | 'prepare' | 'goNow'; minutesToBoarding: number; walkMinutes: number; bufferMinutes: number; spare: number };

/** Honest boarding guidance: boarding time − now − walking time − safety buffer. Never a guarantee. */
export function boardingAdvice(flight: Flight, walkSeconds: number | null, bufferMinutes: number, now = new Date()): BoardingAdvice | null {
  if (!flight.boardingTime || walkSeconds === null) return null;
  const minutesToBoarding = Math.round((new Date(flight.boardingTime).getTime() - now.getTime()) / 60000);
  const walkMinutes = Math.ceil(walkSeconds / 60);
  const spare = minutesToBoarding - walkMinutes - bufferMinutes;
  const level = spare > 15 ? 'sufficient' : spare > 0 ? 'prepare' : 'goNow';
  return { level, minutesToBoarding, walkMinutes, bufferMinutes, spare };
}
