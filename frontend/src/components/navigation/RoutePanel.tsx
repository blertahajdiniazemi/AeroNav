'use client';

import clsx from 'clsx';
import { AlertCircle, ArrowUpDown, ChevronDown, ChevronUp, Flag, MapPin, Navigation, Settings2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { Button, IconButton } from '@/components/ui';
import type { Locale, MapPackage } from '@/lib/map-package/types';
import type { Place } from '@/lib/places';
import type { RouteOptions, RouteOutcome } from '@/lib/routing/types';
import { InstructionList } from './InstructionList';
import { RouteOptionsForm } from './RouteOptionsForm';
import { RouteSummary } from './RouteSummary';

export interface RoutePanelProps {
  pkg: MapPackage;
  locale: Locale;
  start: Place | undefined;
  destination: Place | undefined;
  outcome: RouteOutcome | null;
  options: RouteOptions;
  onOptions: (o: Partial<RouteOptions>) => void;
  onPickStart: () => void;
  onPickDestination: () => void;
  onSwap: () => void;
  onStartNavigation: () => void;
  onSelectStep: (i: number) => void;
  expanded: boolean;
  onToggle: () => void;
  className?: string;
  notice?: ReactNode;
}

function EndpointButton({ label, value, placeholder, icon, onClick }: { label: string; value?: string; placeholder: string; icon: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex h-12 w-full items-center gap-3 rounded-xl border border-line bg-card-2 px-3 text-left hover:bg-line/60 focus-visible:outline-2 focus-visible:outline-focus">
      <span className="flex size-7 shrink-0 items-center justify-center text-brand-ink">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] uppercase tracking-wide text-muted">{label}</span>
        <span className={clsx('block truncate text-sm', value ? 'font-medium text-fg' : 'text-muted')}>{value ?? placeholder}</span>
      </span>
    </button>
  );
}

export function RoutePanel(p: RoutePanelProps) {
  const t = useTranslations();
  const [showOptions, setShowOptions] = useState(false);
  const route = p.outcome?.ok ? p.outcome.route : null;
  const error = p.outcome && !p.outcome.ok ? p.outcome.error : null;
  const name = (pl?: Place) => (pl ? (pl.name[p.locale] ?? pl.name.en) : undefined);

  return (
    <section aria-label={t('a11y.routePanel')} className={clsx('flex max-h-[70dvh] flex-col rounded-t-3xl bg-card shadow-float', p.className)}>
      <button type="button" className="flex w-full items-center justify-center pt-2 pb-1" onClick={p.onToggle} aria-label={p.expanded ? t('a11y.collapsePanel') : t('a11y.expandPanel')} aria-expanded={p.expanded}>
        <span className="h-1.5 w-10 rounded-full bg-line-strong" />
      </button>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {p.notice}
        <div className="flex items-stretch gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <EndpointButton label={t('map.panel.from')} value={name(p.start)} placeholder={t('map.panel.selectStart')} icon={<Flag className="size-5" aria-hidden />} onClick={p.onPickStart} />
            <EndpointButton label={t('map.panel.to')} value={name(p.destination)} placeholder={t('map.panel.selectDestination')} icon={<MapPin className="size-5 text-danger" aria-hidden />} onClick={p.onPickDestination} />
          </div>
          <div className="flex flex-col justify-center gap-1">
            <IconButton label={t('common.actions.swap')} variant="outline" size="sm" onClick={p.onSwap} disabled={!p.start && !p.destination}>
              <ArrowUpDown className="size-4" aria-hidden />
            </IconButton>
            <IconButton label={t('map.panel.options')} variant="outline" size="sm" active={showOptions} aria-expanded={showOptions} onClick={() => setShowOptions((v) => !v)}>
              <Settings2 className="size-4" aria-hidden />
            </IconButton>
          </div>
        </div>
        {!p.start && <p className="mt-2 text-xs text-muted">{t('map.panel.noLivePosition')}</p>}
        {showOptions && (
          <div className="mt-3 rounded-2xl border border-line p-3">
            <RouteOptionsForm options={p.options} onChange={p.onOptions} />
          </div>
        )}
        {error && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm">
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
            <div>
              <p className="font-medium">{error === 'sameStartAndEnd' ? t('map.panel.sameStartAndEnd') : error === 'gateNotFound' ? t('errors.gateNotFound') : t('map.panel.routeUnavailable')}</p>
              {error === 'noRoute' && <p className="text-muted">{t('map.panel.routeUnavailableHint')}</p>}
              {error === 'gateNotFound' && <p className="text-muted">{t('errors.gateNotFoundHint')}</p>}
            </div>
          </div>
        )}
        {route && (
          <div className="mt-3 flex flex-col gap-3">
            <RouteSummary route={route} pkg={p.pkg} locale={p.locale} compact={!p.expanded} />
            <div className="flex gap-2">
              <Button block icon={<Navigation className="size-4" aria-hidden />} onClick={p.onStartNavigation}>
                {t('map.panel.startNavigation')}
              </Button>
              <Button variant="outline" onClick={p.onToggle} icon={p.expanded ? <ChevronDown className="size-4" aria-hidden /> : <ChevronUp className="size-4" aria-hidden />}>
                {p.expanded ? t('map.panel.closeInstructions') : t('map.panel.openInstructions')}
              </Button>
            </div>
            {p.expanded && (
              <div>
                <h3 className="mb-2 text-sm font-semibold">{t('map.panel.instructions')}</h3>
                <InstructionList instructions={route.instructions} floors={p.pkg.floors} locale={p.locale} onSelect={p.onSelectStep} />
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
