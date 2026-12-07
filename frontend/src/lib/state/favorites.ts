import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { safeStorage } from './storage';

export interface SavedPlace {
  iata: string;
  kind: 'gate' | 'facility' | 'checkpoint' | 'vertical' | 'entrance' | 'landmark';
  /** Place key (`gate:<id>`, `facility:<id>`, `node:<id>`). */
  id: string;
  label: string;
}

interface FavoritesState {
  airports: string[];
  places: SavedPlace[];
  toggleAirport: (iata: string) => void;
  isAirportSaved: (iata: string) => boolean;
  togglePlace: (place: SavedPlace) => void;
  isPlaceSaved: (iata: string, id: string) => boolean;
  clear: () => void;
}

export const useFavorites = create<FavoritesState>()(
  persist(
    (set, get) => ({
      airports: [],
      places: [],
      toggleAirport: (iata) =>
        set((s) => ({ airports: s.airports.includes(iata) ? s.airports.filter((x) => x !== iata) : [...s.airports, iata] })),
      isAirportSaved: (iata) => get().airports.includes(iata),
      togglePlace: (place) =>
        set((s) => {
          const exists = s.places.some((p) => p.iata === place.iata && p.id === place.id);
          return { places: exists ? s.places.filter((p) => !(p.iata === place.iata && p.id === place.id)) : [...s.places, place] };
        }),
      isPlaceSaved: (iata, id) => get().places.some((p) => p.iata === iata && p.id === id),
      clear: () => set({ airports: [], places: [] }),
    }),
    { name: 'aeronav.favorites', storage: createJSONStorage(() => safeStorage('local')), version: 1 },
  ),
);
