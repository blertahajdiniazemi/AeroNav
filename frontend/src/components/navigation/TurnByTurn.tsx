'use client';

import clsx from 'clsx';
import { Check, ChevronLeft, ChevronRight, Volume2, VolumeX, X } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useTranslations } from 'use-intl';
import { Button, IconButton } from '@/components/ui';
import { floorLabel, formatMetres, formatMinutes, instructionText } from '@/lib/i18n/format';
import type { Locale, MapPackage } from '@/lib/map-package/types';
import { lt } from '@/lib/map-package/types';
import type { RouteResult } from '@/lib/routing/types';
import { usePreferences } from '@/lib/state/preferences';
import { InstructionIcon } from './InstructionList';
import { useVoice } from './useVoice';

/**
 * Manual turn-by-turn mode. Progress is only advanced when the passenger confirms a step:
 * AeroNav never simulates movement while the indoor position is unknown.
 */
export function TurnByTurn({
  route,
  pkg,
  locale,
  stepIndex,
  onStep,
  onEnd,
  destinationName,
  walkingSpeedMps,
  className,
}: {
  route: RouteResult;
  pkg: MapPackage;
  locale: Locale;
  stepIndex: number;
  onStep: (i: number) => void;
  onEnd: () => void;
  destinationName: string;
  walkingSpeedMps: number;
  className?: string;
}) {
  const t = useTranslations();
  const voiceOn = usePreferences((s) => s.voice);
  const setPref = usePreferences((s) => s.set);
  const { available, speak, stop } = useVoice(locale, voiceOn);
  const steps = route.instructions;
  const i = Math.min(stepIndex, steps.length - 1);
  const current = steps[i];
  const next = steps[i + 1];
  const arrived = i >= steps.length - 1;
  const text = instructionText(t, current, pkg.floors, locale);

  const remaining = useMemo(() => {
    let d = 0;
    for (let k = i; k < steps.length; k++) d += steps[k].distanceM;
    return d;
  }, [steps, i]);

  useEffect(() => {
    speak(arrived ? t('map.panel.arrivedText', { destination: destinationName }) : text);
  }, [text, arrived, destinationName, speak, t]);
  useEffect(() => () => stop(), [stop]);

  return (
    <div className={clsx('flex flex-col gap-3 rounded-t-3xl bg-card p-4 shadow-float', className)} aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">{arrived ? t('map.panel.arrived') : t('map.panel.stepOf', { current: i + 1, total: steps.length })}</span>
        <div className="flex items-center gap-1">
          {available !== false && (
            <IconButton label={t('settings.accessibility.voice')} variant="ghost" size="sm" active={voiceOn} onClick={() => setPref('voice', !voiceOn)}>
              {voiceOn ? <Volume2 className="size-5" aria-hidden /> : <VolumeX className="size-5" aria-hidden />}
            </IconButton>
          )}
          <IconButton label={t('map.panel.endNavigation')} variant="ghost" size="sm" onClick={onEnd}>
            <X className="size-5" aria-hidden />
          </IconButton>
        </div>
      </div>
      <div className="flex items-start gap-3">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-brand text-brand-fg">
          <InstructionIcon type={current.type} className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xl font-semibold leading-snug">{arrived ? t('map.panel.arrivedText', { destination: destinationName }) : text}</p>
          <p className="mt-1 text-sm text-muted">
            {floorLabel(t, pkg.floors, current.type === 'arrive' ? current.floorId : current.targetFloorId ?? current.floorId, locale)}
            {current.checkpoint && ` · ${lt(current.checkpoint.name, locale)}`}
          </p>
        </div>
      </div>
      {!arrived && next && (
        <div className="flex items-center gap-2 rounded-xl bg-card-2 px-3 py-2 text-sm text-muted">
          <InstructionIcon type={next.type} className="size-4 shrink-0" />
          <span className="truncate">
            {t('map.panel.nextStep')}: {instructionText(t, next, pkg.floors, locale)}
          </span>
        </div>
      )}
      <div className="flex items-center justify-between text-xs text-muted">
        <span>
          {t('map.panel.remaining')}: {formatMetres(t, remaining)} · {formatMinutes(t, remaining / walkingSpeedMps)}
        </span>
        <span>{t('map.panel.startKind.manual')}</span>
      </div>
      <div className="flex items-center gap-2">
        <IconButton label={t('map.panel.previousStep')} variant="outline" disabled={i === 0} onClick={() => onStep(i - 1)}>
          <ChevronLeft className="size-5" aria-hidden />
        </IconButton>
        {arrived ? (
          <Button block icon={<Check className="size-4" aria-hidden />} onClick={onEnd}>
            {t('common.actions.done')}
          </Button>
        ) : (
          <Button block icon={<Check className="size-4" aria-hidden />} onClick={() => onStep(i + 1)}>
            {t('map.panel.confirmStep')}
          </Button>
        )}
        <IconButton label={t('map.panel.nextStep')} variant="outline" disabled={arrived} onClick={() => onStep(i + 1)}>
          <ChevronRight className="size-5" aria-hidden />
        </IconButton>
      </div>
    </div>
  );
}
