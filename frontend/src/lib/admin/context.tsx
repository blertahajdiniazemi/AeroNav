'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createApiAdminProvider } from './api-provider';
import { createDemoAdminProvider } from './demo-provider';
import type { AdminProvider, AdminUser } from './types';

interface AdminCtx {
  provider: AdminProvider;
  user: AdminUser | null;
  ready: boolean;
  setUser: (u: AdminUser | null) => void;
}

const Ctx = createContext<AdminCtx | null>(null);
let singleton: AdminProvider | null = null;
let configuredBase: string | undefined;

/**
 * Chooses the admin backend for the whole app: an API base URL (the FastAPI backend) or, without one,
 * the in-browser demo provider. Called once by the Next.js and embed entry points.
 */
export function configureAdminApi(apiBase?: string) {
  const base = apiBase || undefined;
  if (base !== configuredBase) {
    configuredBase = base;
    singleton = null;
  }
}

export function adminProvider(): AdminProvider {
  if (!singleton) singleton = configuredBase ? createApiAdminProvider(configuredBase) : createDemoAdminProvider();
  return singleton;
}

export function AdminProviderProvider({ apiBase, children }: { apiBase?: string; children: ReactNode }) {
  if (apiBase !== undefined) configureAdminApi(apiBase);
  const provider = useMemo(() => adminProvider(), []);
  const [user, setUser] = useState<AdminUser | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    provider.me().then(
      (u) => {
        if (!alive) return;
        setUser(u);
        setReady(true);
      },
      () => alive && setReady(true),
    );
    return () => {
      alive = false;
    };
  }, [provider]);
  return <Ctx.Provider value={{ provider, user, ready, setUser }}>{children}</Ctx.Provider>;
}

export function useAdmin(): AdminCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('AdminProviderProvider is missing');
  return c;
}

export function useAdminQuery<T>(key: string, fn: (p: AdminProvider) => Promise<T>, deps: unknown[] = []) {
  const { provider, user } = useAdmin();
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: unknown; version: number }>({ data: null, loading: true, error: null, version: 0 });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fn(provider).then(
      (data) => alive && setState((s) => ({ data, loading: false, error: null, version: s.version + 1 })),
      (error) => alive && setState((s) => ({ ...s, loading: false, error })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider, user?.id, key, tick, ...deps]);
  return { ...state, refresh: () => setTick((t) => t + 1) };
}
