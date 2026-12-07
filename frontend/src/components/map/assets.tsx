'use client';

import { createContext, useContext, type ReactNode } from 'react';

export interface MapAssets {
  /** MapLibre glyph URL template. Relative in the embed build, absolute in the Next.js app. */
  glyphsUrl: string;
  /** URL of the MapLibre web worker module served as a static file (see scripts/sync-vendor.mjs). */
  workerUrl: string;
  /**
   * Optional bundled glyph ranges keyed `fontstack/range` (base64 data URLs). When set, `glyphsUrl`
   * must use the `aeronav-glyphs://{fontstack}/{range}` template and the map serves the glyphs from
   * memory through a MapLibre custom protocol, so no `.pbf` files need to be hosted.
   */
  inlineGlyphs?: Record<string, string>;
}

/** Custom MapLibre protocol used for bundled glyphs. */
export const INLINE_GLYPH_PROTOCOL = 'aeronav-glyphs';
export const INLINE_GLYPHS_URL = `${INLINE_GLYPH_PROTOCOL}://{fontstack}/{range}`;

export const NEXT_MAP_ASSETS: MapAssets = { glyphsUrl: '/fonts/glyphs/{fontstack}/{range}.pbf', workerUrl: '/vendor/maplibre-gl-worker.mjs' };
export const EMBED_MAP_ASSETS: MapAssets = { glyphsUrl: 'fonts/glyphs/{fontstack}/{range}.pbf', workerUrl: 'vendor/maplibre-gl-worker.mjs' };

const Ctx = createContext<MapAssets>(NEXT_MAP_ASSETS);

export function MapAssetsProvider({ assets, children }: { assets: MapAssets; children: ReactNode }) {
  return <Ctx.Provider value={assets}>{children}</Ctx.Provider>;
}

export function useMapAssets(): MapAssets {
  return useContext(Ctx);
}
