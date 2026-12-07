import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { Locale } from '@/lib/map-package/types';
import { safeStorage } from './storage';

export type ThemePreference = 'system' | 'light' | 'dark';
export type WalkingSpeed = 'slow' | 'normal' | 'fast';
export const WALKING_SPEED_MPS: Record<WalkingSpeed, number> = { slow: 1.0, normal: 1.25, fast: 1.5 };

export interface Preferences {
  preferredLocale: Locale | null;
  theme: ThemePreference;
  largeText: boolean;
  highContrast: boolean;
  reducedMotion: boolean;
  colorBlind: boolean;
  voice: boolean;
  walkingSpeed: WalkingSpeed;
  preferAccessible: boolean;
  avoidStairs: boolean;
  avoidEscalators: boolean;
  safetyBufferMin: number;
  analyticsOptIn: boolean;
  onboardingDone: boolean;
  recentAirports: string[];
  notifications: { gateChanges: boolean; boarding: boolean; delays: boolean; walkReminder: boolean };
}

interface PreferencesState extends Preferences {
  set: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
  setNotification: (key: keyof Preferences['notifications'], value: boolean) => void;
  addRecentAirport: (iata: string) => void;
  reset: () => void;
}

const initial: Preferences = {
  preferredLocale: null,
  theme: 'system',
  largeText: false,
  highContrast: false,
  reducedMotion: false,
  colorBlind: false,
  voice: false,
  walkingSpeed: 'normal',
  preferAccessible: false,
  avoidStairs: false,
  avoidEscalators: false,
  safetyBufferMin: 15,
  analyticsOptIn: false,
  onboardingDone: false,
  recentAirports: [],
  notifications: { gateChanges: true, boarding: true, delays: true, walkReminder: true },
};

export const usePreferences = create<PreferencesState>()(
  persist(
    (set) => ({
      ...initial,
      set: (key, value) => set({ [key]: value } as Partial<Preferences>),
      setNotification: (key, value) => set((s) => ({ notifications: { ...s.notifications, [key]: value } })),
      addRecentAirport: (iata) => set((s) => ({ recentAirports: [iata, ...s.recentAirports.filter((x) => x !== iata)].slice(0, 6) })),
      reset: () => set({ ...initial }),
    }),
    { name: 'aeronav.preferences', storage: createJSONStorage(() => safeStorage('local')), version: 1 },
  ),
);
