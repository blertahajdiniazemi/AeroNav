import type { Floor, Locale, LocalizedText } from '@/lib/map-package/types';
import { lt } from '@/lib/map-package/types';
import type { Instruction } from '@/lib/routing/types';

/** Minimal translator signature shared by use-intl's `useTranslations` and server helpers. */
export type Translator = (key: string, values?: Record<string, string | number | Date>) => string;

export function formatMetres(t: Translator, metres: number): string {
  return t('common.labels.meters', { count: Math.max(1, Math.round(metres)) });
}

export function formatMinutes(t: Translator, seconds: number): string {
  return t('common.labels.minutes', { count: Math.max(1, Math.round(seconds / 60)) });
}

export function floorLabel(t: Translator, floors: Floor[], floorId: string | undefined, locale: Locale): string {
  const f = floors.find((x) => x.id === floorId);
  if (!f) return floorId ?? '';
  return t('common.labels.level', { level: f.level });
}

export function floorName(floors: Floor[], floorId: string | undefined, locale: Locale): string {
  const f = floors.find((x) => x.id === floorId);
  return f ? lt(f.name, locale) : floorId ?? '';
}

const TURN_KEYS: Record<string, [string, string]> = {
  turn_left: ['turnLeft', 'turnLeftAfter'],
  turn_right: ['turnRight', 'turnRightAfter'],
  slight_left: ['slightLeft', 'slightLeftAfter'],
  slight_right: ['slightRight', 'slightRightAfter'],
  sharp_left: ['sharpLeft', 'sharpLeft'],
  sharp_right: ['sharpRight', 'sharpRight'],
  u_turn: ['uTurn', 'uTurn'],
};

const VERTICAL_KEYS: Record<string, string> = {
  elevator_up: 'takeElevatorUp',
  elevator_down: 'takeElevatorDown',
  escalator_up: 'takeEscalatorUp',
  escalator_down: 'takeEscalatorDown',
  stairs_up: 'takeStairsUp',
  stairs_down: 'takeStairsDown',
};

/** Render one structured instruction in the active language. */
export function instructionText(t: Translator, i: Instruction, floors: Floor[], locale: Locale): string {
  const name = (x?: LocalizedText) => lt(x, locale);
  switch (i.type) {
    case 'depart':
      return t('route.instructions.depart', { place: name(i.target) });
    case 'straight':
      return i.target
        ? t('route.instructions.straightTowards', { distance: formatMetres(t, i.distanceM), target: name(i.target) })
        : t('route.instructions.straight', { distance: formatMetres(t, i.distanceM) });
    case 'moving_walkway':
      return t('route.instructions.movingWalkway', { distance: formatMetres(t, i.distanceM) });
    case 'skybridge':
      return t('route.instructions.skybridge', { target: name(i.target) });
    case 'security':
    case 'passport':
    case 'customs':
      return t(`route.instructions.${i.type}`, { name: name(i.checkpoint?.name ?? i.target) });
    case 'enter':
    case 'exit':
      return t(`route.instructions.${i.type}`, { name: name(i.target) });
    case 'arrive': {
      const destination = name(i.target);
      if (i.side === 'left') return t('route.instructions.arriveLeft', { destination });
      if (i.side === 'right') return t('route.instructions.arriveRight', { destination });
      return t('route.instructions.arrive', { destination });
    }
    default: {
      const v = VERTICAL_KEYS[i.type];
      if (v) return t(`route.instructions.${v}`, { floor: floorLabel(t, floors, i.targetFloorId, locale) });
      const turn = TURN_KEYS[i.type];
      if (turn) {
        const [plain, withLandmark] = turn;
        return i.landmark && withLandmark !== plain ? t(`route.instructions.${withLandmark}`, { landmark: name(i.landmark) }) : t(`route.instructions.${plain}`);
      }
      return i.type;
    }
  }
}

export function greetingKey(date = new Date()): 'morning' | 'afternoon' | 'evening' {
  const h = date.getHours();
  if (h < 12) return 'morning';
  if (h < 18) return 'afternoon';
  return 'evening';
}
