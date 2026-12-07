import type { CheckpointType, FacilityCategory, NodeType, ZoneKind } from '@/lib/map-package/types';

export type MapTheme = 'light' | 'dark';

export interface ZoneColors {
  fill: string;
  line: string;
  text: string;
}

/** Zone colours. Every zone also gets a text label and a legend entry: colour is never the only cue. */
const ZONES: Record<MapTheme, Record<'default' | 'colorBlind', Record<ZoneKind, ZoneColors>>> = {
  light: {
    default: {
      landside: { fill: '#dbeafe', line: '#93c5fd', text: '#1d4ed8' },
      airside: { fill: '#dcfce7', line: '#86efac', text: '#15803d' },
      airside_international: { fill: '#ede9fe', line: '#c4b5fd', text: '#6d28d9' },
      arrivals: { fill: '#ffedd5', line: '#fdba74', text: '#c2410c' },
      arrivals_international: { fill: '#fef3c7', line: '#fcd34d', text: '#b45309' },
      restricted: { fill: '#e5e7eb', line: '#9ca3af', text: '#4b5563' },
      unknown: { fill: '#f1f5f9', line: '#cbd5e1', text: '#475569' },
    },
    colorBlind: {
      landside: { fill: '#cfe8f8', line: '#56b4e9', text: '#0b5f91' },
      airside: { fill: '#cde9df', line: '#009e73', text: '#00634a' },
      airside_international: { fill: '#f1dbe9', line: '#cc79a7', text: '#8a3f6c' },
      arrivals: { fill: '#fae4c4', line: '#e69f00', text: '#8a5e00' },
      arrivals_international: { fill: '#fbf5c8', line: '#f0e442', text: '#6b6400' },
      restricted: { fill: '#e5e7eb', line: '#9ca3af', text: '#4b5563' },
      unknown: { fill: '#f1f5f9', line: '#cbd5e1', text: '#475569' },
    },
  },
  dark: {
    default: {
      landside: { fill: '#1e3a5f', line: '#3b82f6', text: '#bfdbfe' },
      airside: { fill: '#14432d', line: '#22c55e', text: '#bbf7d0' },
      airside_international: { fill: '#3b2a6b', line: '#a78bfa', text: '#ddd6fe' },
      arrivals: { fill: '#5a2e0f', line: '#fb923c', text: '#fed7aa' },
      arrivals_international: { fill: '#4d3b05', line: '#fbbf24', text: '#fde68a' },
      restricted: { fill: '#2b303a', line: '#6b7280', text: '#d1d5db' },
      unknown: { fill: '#1e293b', line: '#475569', text: '#cbd5e1' },
    },
    colorBlind: {
      landside: { fill: '#163d57', line: '#56b4e9', text: '#bfe3f7' },
      airside: { fill: '#0f3f32', line: '#009e73', text: '#b9e6d7' },
      airside_international: { fill: '#4a2a3f', line: '#cc79a7', text: '#f1d4e4' },
      arrivals: { fill: '#553a08', line: '#e69f00', text: '#f7dfae' },
      arrivals_international: { fill: '#4d4a10', line: '#f0e442', text: '#f8f3b8' },
      restricted: { fill: '#2b303a', line: '#6b7280', text: '#d1d5db' },
      unknown: { fill: '#1e293b', line: '#475569', text: '#cbd5e1' },
    },
  },
};

export function zoneColors(theme: MapTheme, colorBlind: boolean): Record<ZoneKind, ZoneColors> {
  return ZONES[theme][colorBlind ? 'colorBlind' : 'default'];
}

export interface BasePalette {
  exterior: string;
  building: string;
  corridor: string;
  room: string;
  roomLine: string;
  wall: string;
  checkpointArea: string;
  route: string;
  routeCasing: string;
  routeOther: string;
  label: string;
  labelHalo: string;
  gate: string;
  gateText: string;
}

export const BASE: Record<MapTheme, BasePalette> = {
  light: {
    exterior: '#e9edf3',
    building: '#f8fafc',
    corridor: '#ffffff',
    room: '#f1f5f9',
    roomLine: '#cbd5e1',
    wall: '#334155',
    checkpointArea: '#fde68a',
    route: '#2563eb',
    routeCasing: '#ffffff',
    routeOther: '#93c5fd',
    label: '#0f172a',
    labelHalo: '#ffffff',
    gate: '#0b1628',
    gateText: '#ffffff',
  },
  dark: {
    exterior: '#0b1220',
    building: '#111a2b',
    corridor: '#1a2538',
    room: '#243149',
    roomLine: '#3b4a63',
    wall: '#cbd5e1',
    checkpointArea: '#92400e',
    route: '#60a5fa',
    routeCasing: '#0b1220',
    routeOther: '#3b5f93',
    label: '#f1f5f9',
    labelHalo: '#0b1220',
    gate: '#e2e8f0',
    gateText: '#0b1628',
  },
};

export type IconKey = FacilityCategory | CheckpointType | Extract<NodeType, 'elevator' | 'escalator' | 'stairs' | 'entrance' | 'gate' | 'landmark'>;

const GROUP_COLORS: Record<string, string> = {
  food: '#ea580c',
  shop: '#db2777',
  service: '#2563eb',
  toilets: '#0d9488',
  transport: '#475569',
  checkin: '#4f46e5',
  lounge: '#7c3aed',
  medical: '#dc2626',
  info: '#0284c7',
  vertical: '#64748b',
  security: '#d97706',
  passport: '#6d28d9',
  customs: '#be123c',
  entrance: '#16a34a',
  gate: '#0b1628',
  landmark: '#64748b',
};

const ICON_GROUP: Record<IconKey, string> = {
  restaurant: 'food',
  cafe: 'food',
  fast_food: 'food',
  duty_free: 'shop',
  fashion: 'shop',
  electronics: 'shop',
  shop: 'shop',
  pharmacy: 'medical',
  toilets: 'toilets',
  baby_care: 'toilets',
  family: 'toilets',
  prayer_room: 'service',
  smoking_area: 'service',
  lounge: 'lounge',
  charging: 'service',
  atm: 'service',
  currency_exchange: 'service',
  medical: 'medical',
  information: 'info',
  taxi: 'transport',
  train: 'transport',
  bus: 'transport',
  car_rental: 'transport',
  parking: 'transport',
  check_in: 'checkin',
  self_check_in: 'checkin',
  baggage_claim: 'checkin',
  baggage_services: 'checkin',
  security: 'security',
  passport: 'passport',
  customs: 'customs',
  elevator: 'vertical',
  escalator: 'vertical',
  stairs: 'vertical',
  entrance: 'entrance',
  gate: 'gate',
  landmark: 'landmark',
};

export function iconColor(key: IconKey, theme: MapTheme): string {
  const c = GROUP_COLORS[ICON_GROUP[key] ?? 'landmark'] ?? GROUP_COLORS.landmark;
  if (theme === 'dark' && key === 'gate') return '#e2e8f0';
  return c;
}

export function iconTextColor(key: IconKey, theme: MapTheme): string {
  return theme === 'dark' && key === 'gate' ? '#0b1628' : '#ffffff';
}
