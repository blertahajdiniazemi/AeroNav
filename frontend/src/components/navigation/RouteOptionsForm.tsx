'use client';

import { Accessibility, Timer, Ruler } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { SegmentedControl, Switch } from '@/components/ui';
import type { RouteOptions, RouteProfile } from '@/lib/routing/types';
import { WALKING_SPEED_MPS, usePreferences, type WalkingSpeed } from '@/lib/state/preferences';

export function RouteOptionsForm({ options, onChange }: { options: RouteOptions; onChange: (o: Partial<RouteOptions>) => void }) {
  const t = useTranslations();
  const walkingSpeed = usePreferences((s) => s.walkingSpeed);
  const setPref = usePreferences((s) => s.set);
  const accessible = options.wheelchair && options.elevatorsOnly;
  return (
    <div className="flex flex-col gap-3">
      <div>
        <p className="mb-1 text-sm font-medium">{t('map.panel.profile')}</p>
        <SegmentedControl<RouteProfile>
          label={t('map.panel.profile')}
          value={options.profile}
          onChange={(profile) => onChange({ profile })}
          options={[
            { value: 'fastest', label: t('map.panel.fastest'), icon: <Timer className="size-4" aria-hidden /> },
            { value: 'shortest', label: t('map.panel.shortest'), icon: <Ruler className="size-4" aria-hidden /> },
          ]}
        />
      </div>
      <div className="rounded-xl border border-line px-3">
        <Switch
          label={t('map.panel.accessible')}
          description={t('map.panel.accessibleHint')}
          checked={accessible}
          onChange={(v) => onChange(v ? { wheelchair: true, elevatorsOnly: true, avoidStairs: true, avoidEscalators: true } : { wheelchair: false, elevatorsOnly: false })}
        />
        <Switch label={t('map.panel.avoidStairs')} checked={options.avoidStairs} onChange={(v) => onChange({ avoidStairs: v, ...(v ? {} : { elevatorsOnly: false, wheelchair: false }) })} />
        <Switch label={t('map.panel.avoidEscalators')} checked={options.avoidEscalators} onChange={(v) => onChange({ avoidEscalators: v, ...(v ? {} : { elevatorsOnly: false, wheelchair: false }) })} />
        <Switch label={t('map.panel.elevatorsOnly')} checked={options.elevatorsOnly} onChange={(v) => onChange(v ? { elevatorsOnly: true, avoidStairs: true, avoidEscalators: true } : { elevatorsOnly: false, wheelchair: false })} />
      </div>
      <div>
        <p className="mb-1 flex items-center gap-1.5 text-sm font-medium">
          <Accessibility className="size-4" aria-hidden />
          {t('map.panel.walkingSpeed')}
        </p>
        <SegmentedControl<WalkingSpeed>
          label={t('map.panel.walkingSpeed')}
          value={walkingSpeed}
          onChange={(v) => {
            setPref('walkingSpeed', v);
            onChange({ walkingSpeedMps: WALKING_SPEED_MPS[v] });
          }}
          options={(['slow', 'normal', 'fast'] as WalkingSpeed[]).map((v) => ({ value: v, label: t(`settings.navigation.speeds.${v}`).replace(/\s*\(.*\)$/, '') }))}
        />
      </div>
    </div>
  );
}
