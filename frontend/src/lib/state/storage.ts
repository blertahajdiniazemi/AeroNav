import type { StateStorage } from 'zustand/middleware';

/**
 * Web Storage can be missing or throw (private mode, sandboxed embeds). Every store falls back to
 * an in-memory map so the application keeps working for the current session.
 */
const memory = new Map<string, string>();

export function safeStorage(kind: 'local' | 'session'): StateStorage {
  const get = (): Storage | null => {
    try {
      if (typeof window === 'undefined') return null;
      const s = kind === 'local' ? window.localStorage : window.sessionStorage;
      const probe = '__aeronav_probe__';
      s.setItem(probe, '1');
      s.removeItem(probe);
      return s;
    } catch {
      return null;
    }
  };
  return {
    getItem: (name) => {
      const s = get();
      try {
        return s ? s.getItem(name) : memory.get(name) ?? null;
      } catch {
        return memory.get(name) ?? null;
      }
    },
    setItem: (name, value) => {
      const s = get();
      try {
        if (s) s.setItem(name, value);
        else memory.set(name, value);
      } catch {
        memory.set(name, value);
      }
    },
    removeItem: (name) => {
      const s = get();
      try {
        if (s) s.removeItem(name);
      } catch {
        /* ignore */
      }
      memory.delete(name);
    },
  };
}
