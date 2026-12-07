'use client';

import clsx from 'clsx';
import { ArrowDown, ArrowUp, ArrowUpLeft, ArrowUpRight, CornerUpLeft, CornerUpRight, DoorOpen, Flag, Footprints, MoveRight, RotateCcw, ShieldCheck, Stamp, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { floorLabel, formatMetres, instructionText } from '@/lib/i18n/format';
import type { Floor, Locale } from '@/lib/map-package/types';
import type { Instruction, InstructionType } from '@/lib/routing/types';

const ICONS: Record<InstructionType, LucideIcon> = {
  depart: Flag,
  straight: ArrowUp,
  turn_left: CornerUpLeft,
  turn_right: CornerUpRight,
  slight_left: ArrowUpLeft,
  slight_right: ArrowUpRight,
  sharp_left: CornerUpLeft,
  sharp_right: CornerUpRight,
  u_turn: RotateCcw,
  elevator_up: ArrowUp,
  elevator_down: ArrowDown,
  escalator_up: ArrowUp,
  escalator_down: ArrowDown,
  stairs_up: ArrowUp,
  stairs_down: ArrowDown,
  security: ShieldCheck,
  passport: Stamp,
  customs: Stamp,
  moving_walkway: MoveRight,
  skybridge: MoveRight,
  enter: DoorOpen,
  exit: DoorOpen,
  arrive: Flag,
};

export function InstructionIcon({ type, className }: { type: InstructionType; className?: string }) {
  const Icon = ICONS[type] ?? Footprints;
  return <Icon className={className} aria-hidden />;
}

export function InstructionList({ instructions, floors, locale, activeIndex, onSelect, compact }: { instructions: Instruction[]; floors: Floor[]; locale: Locale; activeIndex?: number; onSelect?: (index: number) => void; compact?: boolean }) {
  const t = useTranslations();
  return (
    <ol aria-label={t('a11y.stepList')} className="flex flex-col">
      {instructions.map((ins, i) => {
        const active = activeIndex === i;
        const isVertical = ins.targetFloorId !== undefined;
        const Row = onSelect ? 'button' : 'div';
        return (
          <li key={i} className="relative pl-8">
            {i < instructions.length - 1 && <span className="absolute left-[15px] top-8 h-[calc(100%-1rem)] w-0.5 bg-line" aria-hidden />}
            <span className={clsx('absolute left-0 top-1.5 flex size-8 items-center justify-center rounded-full border', active ? 'border-brand bg-brand text-brand-fg' : 'border-line bg-card text-fg')}>
              <InstructionIcon type={ins.type} className="size-4" />
            </span>
            <Row
              type={onSelect ? 'button' : undefined}
              onClick={onSelect ? () => onSelect(i) : undefined}
              className={clsx('flex w-full flex-col items-start gap-0.5 rounded-xl px-2 py-2 text-left', onSelect && 'hover:bg-card-2', active && 'bg-brand/10')}
              aria-current={active ? 'step' : undefined}
            >
              <span className={clsx('text-sm text-fg', active && 'font-semibold')}>{instructionText(t, ins, floors, locale)}</span>
              {!compact && (
                <span className="text-xs text-muted">
                  {isVertical ? `${floorLabel(t, floors, ins.floorId, locale)} → ${floorLabel(t, floors, ins.targetFloorId, locale)}` : floorLabel(t, floors, ins.floorId, locale)}
                  {ins.distanceM > 0 && ` · ${formatMetres(t, ins.distanceM)}`}
                </span>
              )}
            </Row>
          </li>
        );
      })}
    </ol>
  );
}
