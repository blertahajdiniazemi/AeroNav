import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { RouteOptions } from '@/lib/routing/types';
import { DEFAULT_ROUTE_OPTIONS } from '@/lib/routing/types';
import { safeStorage } from './storage';

export type StartKind = 'manual' | 'estimated' | 'detected';

export interface PlaceRef {
  kind: 'gate' | 'facility' | 'node';
  id: string;
  nodeId: string;
}

export interface FollowedFlight {
  flightNumber: string;
  date: string;
  iata: string;
}

/**
 * The active navigation session. It lives outside the React tree and is persisted to
 * sessionStorage, so switching the interface language (a soft navigation to another locale
 * prefix) or reloading never interrupts an active route.
 */
interface SessionState {
  iata: string | null;
  start: PlaceRef | null;
  startKind: StartKind;
  destination: PlaceRef | null;
  options: RouteOptions;
  navigating: boolean;
  stepIndex: number;
  floorId: string | null;
  terminalId: string | null;
  followedFlight: FollowedFlight | null;
  setAirport: (iata: string) => void;
  setStart: (p: PlaceRef | null, kind?: StartKind) => void;
  setDestination: (p: PlaceRef | null) => void;
  swap: () => void;
  setOptions: (o: Partial<RouteOptions>) => void;
  setNavigating: (v: boolean) => void;
  setStepIndex: (i: number) => void;
  setFloor: (floorId: string | null) => void;
  setTerminal: (terminalId: string | null) => void;
  setFollowedFlight: (f: FollowedFlight | null) => void;
  clearRoute: () => void;
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      iata: null,
      start: null,
      startKind: 'manual',
      destination: null,
      options: { ...DEFAULT_ROUTE_OPTIONS },
      navigating: false,
      stepIndex: 0,
      floorId: null,
      terminalId: null,
      followedFlight: null,
      setAirport: (iata) =>
        set((s) => (s.iata === iata ? {} : { iata, start: null, destination: null, navigating: false, stepIndex: 0, floorId: null, terminalId: null })),
      setStart: (p, kind = 'manual') => set({ start: p, startKind: kind, navigating: false, stepIndex: 0 }),
      setDestination: (p) => set({ destination: p, navigating: false, stepIndex: 0 }),
      swap: () => set((s) => ({ start: s.destination, destination: s.start, navigating: false, stepIndex: 0 })),
      setOptions: (o) => set((s) => ({ options: { ...s.options, ...o } })),
      setNavigating: (v) => set({ navigating: v, stepIndex: 0 }),
      setStepIndex: (i) => set({ stepIndex: i }),
      setFloor: (floorId) => set({ floorId }),
      setTerminal: (terminalId) => set({ terminalId }),
      setFollowedFlight: (f) => set({ followedFlight: f }),
      clearRoute: () => set({ start: null, destination: null, navigating: false, stepIndex: 0 }),
    }),
    { name: 'aeronav.session', storage: createJSONStorage(() => safeStorage('session')), version: 1 },
  ),
);
