'use client';

import { AlertTriangle, CheckCircle2, Clock, Info, MapPinOff, Wifi, WifiOff } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { Badge, type Tone } from '@/components/ui';
import { useOnline } from '@/lib/data/context';
import type { MappingStatus } from '@/lib/map-package/types';

export const COVERAGE_TONE: Record<MappingStatus, Tone> = {
  fully_mapped_verified: 'success',
  partially_mapped: 'warning',
  basic_information: 'neutral',
  mapping_in_progress: 'info',
  navigation_unavailable: 'danger',
};

export function CoverageBadge({ status, short }: { status: MappingStatus; short?: boolean }) {
  const t = useTranslations();
  const Icon = status === 'fully_mapped_verified' ? CheckCircle2 : status === 'partially_mapped' ? AlertTriangle : status === 'mapping_in_progress' ? Clock : status === 'navigation_unavailable' ? MapPinOff : Info;
  return (
    <Badge tone={COVERAGE_TONE[status]} icon={<Icon className="size-3.5" aria-hidden />} title={t(`coverage.${status}.description`)}>
      {short && status === 'fully_mapped_verified' ? t('common.labels.verified') : t(`coverage.${status}.label`)}
    </Badge>
  );
}

export function FictionalBadge() {
  const t = useTranslations();
  return (
    <Badge tone="violet" icon={<Info className="size-3.5" aria-hidden />}>
      {t('airports.fictionalBadge')}
    </Badge>
  );
}

export function OnlineBadge() {
  const t = useTranslations();
  const online = useOnline();
  return (
    <Badge tone={online ? 'success' : 'warning'} icon={online ? <Wifi className="size-3.5" aria-hidden /> : <WifiOff className="size-3.5" aria-hidden />}>
      {online ? t('common.labels.online') : t('common.labels.offline')}
    </Badge>
  );
}

export function OfflineBanner() {
  const t = useTranslations();
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="flex items-center gap-2 bg-warning/15 px-4 py-2 text-sm text-fg">
      <WifiOff className="size-4 shrink-0" aria-hidden />
      {t('errors.network')}
    </div>
  );
}
