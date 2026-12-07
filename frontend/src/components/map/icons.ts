import type { IconKey } from './palette';

/** 24×24 stroke paths (round caps/joins, width 2). Text glyphs are used where a letter is the universal sign. */
const PATHS: Partial<Record<IconKey, string>> = {
  restaurant: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2 M7 2v20 M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7',
  cafe: 'M17 8h1a4 4 0 1 1 0 8h-1 M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z M6 2v2 M10 2v2 M14 2v2',
  fast_food: 'M4 10h16 M4 14h16 M4 17a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2 M5 10a7 7 0 0 1 14 0',
  duty_free: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z M3 6h18 M16 10a4 4 0 0 1-8 0',
  fashion: 'M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23Z',
  electronics: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z M12 18h.01',
  shop: 'M3 9l1.5-5h15L21 9 M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0V9Z M5 13v8h14v-8 M10 21v-5h4v5',
  pharmacy: 'M12 5v14 M5 12h14',
  baby_care: 'M9 12h.01 M15 12h.01 M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5 M19 6.3a9 9 0 0 1 1.8 3.9 2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1',
  family: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M22 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
  prayer_room: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z',
  smoking_area: 'M18 12H2v4h16Z M22 12v4 M7 12v4 M18 8c0-2.5-2-2.5-2-5 M22 8c0-2.5-2-2.5-2-5',
  lounge: 'M19 9V6a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v3 M3 16a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5a2 2 0 0 0-4 0v2H7v-2a2 2 0 0 0-4 0Z M5 18v2 M19 18v2',
  charging: 'M13 2 3 14h9l-1 8 10-12h-9l1-8Z',
  atm: 'M2 6h20v12H2Z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z M6 12h.01 M18 12h.01',
  currency_exchange: 'M8 3 4 7l4 4 M4 7h16 M16 21l4-4-4-4 M20 17H4',
  medical: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z M12 8v8 M8 12h8',
  taxi: 'M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2 M7 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z M13 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z M9 7V4h4v3',
  car_rental: 'M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2 M7 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z M13 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z',
  train: 'M8 3.1V7a4 4 0 0 0 8 0V3.1 M4 11h16 M4 15.3V7a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v8.3 M4 15.3a4 4 0 0 0 4 3.7h8a4 4 0 0 0 4-3.7 M8 19l-2 3 M16 19l2 3 M9 15h.01 M15 15h.01',
  bus: 'M8 6v6 M15 6v6 M2 12h19.6 M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3 M7 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z M15 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z',
  check_in: 'M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z M13 5v2 M13 17v2 M13 11v2',
  self_check_in: 'M4 3h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z M8 21h8 M12 15v6',
  baggage_claim: 'M6 20a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2 M8 18V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v12 M10 20h4 M8 20h.01 M16 20h.01',
  baggage_services: 'M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16 M2 6h20v14H2Z',
  gate: 'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2Z',
  security: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1Z M9 12l2 2 4-4',
  passport: 'M4 2h16a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z M7 18h10',
  customs: 'M7 9h10 M12 2v7 M5 22h14 M8 13h8l1 9H7Z',
  elevator: 'M3 3h18v18H3Z M8 9l2-3 2 3 M10 6v12 M14 15l2 3 2-3 M16 6v12',
  escalator: 'M3 19h4L17 7h4 M7 19v-3 M11 15v-3 M15 11V8',
  stairs: 'M4 20h4v-4h4v-4h4V8h4',
  entrance: 'M13 4h3a2 2 0 0 1 2 2v14 M2 20h3 M13 20h9 M10 12v.01 M13 4.56v16.88a.5.5 0 0 1-.6.5L5 20V4l7.4-1.5a.5.5 0 0 1 .6.5Z',
  landmark: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
};

const TEXT: Partial<Record<IconKey, string>> = { toilets: 'WC', information: 'i', parking: 'P' };

export const ICON_SIZE = 44;

/** Rasterise a round category icon for MapLibre `addImage` (lazily, via `styleimagemissing`). */
export function renderIcon(key: IconKey, bg: string, fg: string, pixelRatio: number): { width: number; height: number; data: Uint8ClampedArray } | null {
  if (typeof document === 'undefined') return null;
  const px = Math.round(ICON_SIZE * pixelRatio);
  const canvas = document.createElement('canvas');
  canvas.width = px;
  canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const c = px / 2;
  ctx.beginPath();
  ctx.arc(c, c, c - 1.5 * pixelRatio, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 2 * pixelRatio;
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.stroke();

  const text = TEXT[key];
  if (text) {
    ctx.fillStyle = fg;
    ctx.font = `${text === 'i' ? 'italic ' : ''}700 ${Math.round(px * (text.length > 1 ? 0.38 : 0.5))}px Inter, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, c, c + px * 0.02);
  } else {
    const path = PATHS[key] ?? PATHS.landmark!;
    const scale = (px * 0.56) / 24;
    ctx.save();
    ctx.translate(c - 12 * scale, c - 12 * scale);
    ctx.scale(scale, scale);
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = fg;
    ctx.stroke(new Path2D(path));
    ctx.restore();
  }
  const img = ctx.getImageData(0, 0, px, px);
  return { width: px, height: px, data: img.data };
}

export const ICON_PREFIX = 'an-icon:';

export function iconImageId(key: IconKey, theme: 'light' | 'dark'): string {
  return `${ICON_PREFIX}${key}:${theme}`;
}

export function parseIconImageId(id: string): { key: IconKey; theme: 'light' | 'dark' } | null {
  if (!id.startsWith(ICON_PREFIX)) return null;
  const [key, theme] = id.slice(ICON_PREFIX.length).split(':');
  if (!key || (theme !== 'light' && theme !== 'dark')) return null;
  return { key: key as IconKey, theme };
}

export { PATHS as ICON_PATHS, TEXT as ICON_TEXT };
