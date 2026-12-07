'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AirportRecord, MapPackage } from '@/lib/map-package/types';
import type { AirportDataProvider, Coverage } from './provider';
import { staticProvider } from './static-provider';

const Ctx = createContext<AirportDataProvider>(staticProvider);

export function DataProviderProvider({ provider, children }: { provider: AirportDataProvider; children: ReactNode }) {
  return <Ctx.Provider value={provider}>{children}</Ctx.Provider>;
}

export function useAirportData(): AirportDataProvider {
  return useContext(Ctx);
}

interface AsyncState<T> {
  data: T | null;
  loading: boolean;
  error: unknown;
}

function useAsync<T>(key: string, fn: () => Promise<T>): AsyncState<T> {
  const [state, setState] = useState<AsyncState<T>>({ data: null, loading: true, error: null });
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn().then(
      (data) => alive && setState({ data, loading: false, error: null }),
      (error) => alive && setState({ data: null, loading: false, error }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

export function useAirports() {
  const p = useAirportData();
  return useAsync<AirportRecord[]>(`airports:${p.mode}`, () => p.listAirports());
}

export function useAirport(iata: string | null) {
  const p = useAirportData();
  return useAsync<AirportRecord | null>(`airport:${p.mode}:${iata}`, () => (iata ? p.getAirport(iata) : Promise.resolve(null)));
}

export function useMapPackage(iata: string | null) {
  const p = useAirportData();
  return useAsync<MapPackage | null>(`map:${p.mode}:${iata}`, () => (iata ? p.getMapPackage(iata) : Promise.resolve(null)));
}

export function useCoverage(iata: string | null) {
  const p = useAirportData();
  return useAsync<Coverage | null>(`coverage:${p.mode}:${iata}`, () => (iata ? p.getCoverage(iata) : Promise.resolve(null)));
}

/** Browser connectivity (never assumes online: unknown counts as online until the browser says otherwise). */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    setOnline(navigator.onLine);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}
