'use client';

import { useEffect, useState } from 'react';
import { usePreferences } from '@/lib/state/preferences';

export function useSystemDark(): boolean {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    setDark(mq.matches);
    const on = (e: MediaQueryListEvent) => setDark(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return dark;
}

export function useResolvedTheme(): 'light' | 'dark' {
  const theme = usePreferences((s) => s.theme);
  const systemDark = useSystemDark();
  return theme === 'dark' || (theme === 'system' && systemDark) ? 'dark' : 'light';
}

/** Applies appearance and accessibility preferences as classes on <html>. */
export function ThemeManager() {
  const resolved = useResolvedTheme();
  const largeText = usePreferences((s) => s.largeText);
  const highContrast = usePreferences((s) => s.highContrast);
  const reducedMotion = usePreferences((s) => s.reducedMotion);
  useEffect(() => {
    const el = document.documentElement;
    el.classList.toggle('dark', resolved === 'dark');
    el.classList.toggle('large-text', largeText);
    el.classList.toggle('high-contrast', highContrast);
    el.classList.toggle('reduce-motion', reducedMotion);
  }, [resolved, largeText, highContrast, reducedMotion]);
  return null;
}
