'use client';

import { AlertTriangle, Camera, CheckCircle2, Clock, Navigation, Plane, XCircle } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { AppShell } from '@/components/layout/AppShell';
import { Badge, Button, Card, Input, KeyValue, Section, Select, useToast } from '@/components/ui';
import { useAirportData, useAirports, useMapPackage } from '@/lib/data/context';
import { boardingAdvice, createSimulatedProvider } from '@/lib/flights/simulated';
import type { Flight } from '@/lib/flights/types';
import { formatMinutes } from '@/lib/i18n/format';
import { useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';
import { computeRoute } from '@/lib/routing';
import { usePreferences } from '@/lib/state/preferences';
import { useSession } from '@/lib/state/session';

const today = () => new Date().toISOString().slice(0, 10);

export function FlightsScreen() {
  const t = useTranslations();
  const router = useAppRouter();
  const locale = router.locale;
  const toast = useToast();
  const provider = useAirportData();
  const { data: airports } = useAirports();
  const session = useSession();
  const buffer = usePreferences((s) => s.safetyBufferMin);
  const flightProvider = useMemo(() => createSimulatedProvider((iata) => provider.getMapPackage(iata)), [provider]);

  const [iata, setIata] = useState(session.followedFlight?.iata ?? session.iata ?? 'DMO');
  const [flightNumber, setFlightNumber] = useState(session.followedFlight?.flightNumber ?? '');
  const [date, setDate] = useState(session.followedFlight?.date ?? today());
  const [flight, setFlight] = useState<Flight | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'notFound' | 'found'>('idle');
  const { data: pkg } = useMapPackage(flight?.origin ?? null);

  const search = async (fn = flightNumber, d = date, code = iata) => {
    if (!fn.trim()) return;
    setState('loading');
    const f = await flightProvider.find(fn, d, code);
    setFlight(f);
    setState(f ? 'found' : 'notFound');
  };

  // Restore a followed flight.
  useEffect(() => {
    if (session.followedFlight && state === 'idle') search(session.followedFlight.flightNumber, session.followedFlight.date, session.followedFlight.iata);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const gate = flight?.gate ? pkg?.gates.find((g) => g.code.toUpperCase() === flight.gate!.toUpperCase()) : undefined;
  const walk = useMemo(() => {
    if (!pkg || !gate || !session.start || session.iata !== pkg.airport.iata) return null;
    const o = computeRoute(pkg, { nodeId: session.start.nodeId }, { nodeId: gate.nodeId }, session.options);
    return o.ok ? o.route : null;
  }, [pkg, gate, session.start, session.iata, session.options]);
  const advice = flight ? boardingAdvice(flight, walk ? walk.durationS : null, buffer) : null;
  const following = !!session.followedFlight && !!flight && session.followedFlight.flightNumber === flight.flightNumber && session.followedFlight.date === flight.date;

  const fmtTime = (iso: string | null) => (iso ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '—');
  const options = (airports ?? []).map((a) => ({ value: a.iata, label: `${a.iata} · ${a.name}` }));

  return (
    <AppShell title={t('flights.title')}>
      <div className="flex flex-col gap-5">
        <div>
          <h2 className="text-2xl font-bold tracking-tight">{t('flights.subtitle')}</h2>
          <p className="text-sm text-muted">{t('flights.intro')}</p>
        </div>

        <Card className="p-4">
          <h3 className="font-semibold">{t('flights.manualEntry')}</h3>
          <form
            className="mt-3 grid gap-3 sm:grid-cols-3"
            onSubmit={(e) => {
              e.preventDefault();
              search();
            }}
          >
            <Select label={t('airports.selectAirport')} value={iata} onChange={(e) => setIata(e.target.value)} options={options.length ? options : [{ value: iata, label: iata }]} />
            <Input label={t('flights.flightNumber')} value={flightNumber} onChange={(e) => setFlightNumber(e.target.value)} placeholder={t('flights.flightNumberPlaceholder')} autoCapitalize="characters" />
            <Input label={t('flights.date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <div className="sm:col-span-3">
              <Button type="submit" loading={state === 'loading'} icon={<Plane className="size-4" aria-hidden />}>
                {t('flights.search')}
              </Button>
            </div>
          </form>
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-warning/10 p-3 text-xs">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
            {t('flights.demoNotice')}
          </p>
        </Card>

        {state === 'notFound' && (
          <Card className="p-4">
            <p className="flex items-start gap-2 text-sm">
              <XCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
              <span>
                {t('flights.notFound', { query: flightNumber })} {t('flights.unavailable')} {t('errors.flightUnavailableHint')}
              </span>
            </p>
          </Card>
        )}

        {flight && (
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xl font-bold">{flight.flightNumber}</p>
                <p className="text-sm text-muted">
                  {flight.origin} → {flight.destination} · {flight.date}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone={flight.live ? 'success' : 'warning'}>{flight.live ? t('common.labels.live') : t('common.labels.simulated')}</Badge>
                <Badge tone={flight.status === 'cancelled' ? 'danger' : flight.status === 'delayed' || flight.status === 'gate_changed' ? 'warning' : 'info'}>{t(`flights.statuses.${flight.status}`)}</Badge>
              </div>
            </div>
            <KeyValue
              className="mt-3"
              rows={[
                { label: t('flights.fields.airline'), value: flight.airline },
                { label: t('flights.fields.scheduled'), value: fmtTime(flight.scheduledDeparture) },
                { label: t('flights.fields.estimated'), value: fmtTime(flight.estimatedDeparture) },
                { label: t('flights.fields.boarding'), value: fmtTime(flight.boardingTime) },
                { label: t('flights.fields.terminal'), value: flight.terminal ?? t('common.labels.unknown') },
                { label: t('flights.fields.gate'), value: flight.gate ?? t('flights.gateUnknown') },
                { label: t('flights.fields.provider'), value: `${flight.provider} (${t('common.labels.simulated').toLowerCase()})` },
                { label: t('flights.fields.lastUpdated'), value: fmtTime(flight.updatedAt) },
              ]}
            />
            {flight.status === 'gate_changed' && flight.previousGate && flight.gate && (
              <div className="mt-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
                <p className="font-semibold">{t('flights.gateChange.title')}</p>
                <p>{t('flights.gateChange.text', { previous: flight.previousGate, next: flight.gate })}</p>
                {walk && <p className="text-muted">{t('flights.gateChange.newTime', { time: formatMinutes(t, walk.durationS) })}</p>}
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {flight.gate &&
                (gate ? (
                  <Button icon={<Navigation className="size-4" aria-hidden />} onClick={() => router.push(routes.map(flight.origin, { to: `gate:${gate.id}` }))}>
                    {t('flights.navigateToGate', { gate: flight.gate })}
                  </Button>
                ) : (
                  <Badge tone="neutral">{t('flights.gateNotOnMap', { gate: flight.gate })}</Badge>
                ))}
              <Button
                variant={following ? 'outline' : 'secondary'}
                onClick={() => {
                  session.setFollowedFlight(following ? null : { flightNumber: flight.flightNumber, date: flight.date, iata: flight.origin });
                  toast(following ? t('flights.unlinkFlight') : t('flights.linked'), 'success');
                }}
              >
                {following ? t('flights.unlinkFlight') : t('flights.linkFlight')}
              </Button>
            </div>
          </Card>
        )}

        {flight && (
          <Section title={t('flights.boardingAssistant.title')}>
            <Card className="p-4">
              {advice ? (
                <>
                  <div className="flex items-center gap-2">
                    {advice.level === 'sufficient' ? <CheckCircle2 className="size-5 text-success" aria-hidden /> : advice.level === 'prepare' ? <Clock className="size-5 text-warning" aria-hidden /> : <AlertTriangle className="size-5 text-danger" aria-hidden />}
                    <p className="font-semibold">{t(`flights.boardingAssistant.${advice.level}`)}</p>
                  </div>
                  <p className="mt-2 text-sm">{t('flights.boardingAssistant.message', { minutes: Math.max(0, advice.minutesToBoarding), walk: advice.walkMinutes })}</p>
                  <p className="text-xs text-muted">{t('flights.boardingAssistant.buffer', { minutes: advice.bufferMinutes })}</p>
                </>
              ) : (
                <p className="text-sm text-muted">{t('flights.boardingAssistant.needsRoute')}</p>
              )}
              <p className="mt-3 text-xs text-muted">{t('flights.boardingAssistant.disclaimer')}</p>
            </Card>
          </Section>
        )}

        <Section title={t('flights.scanner.title')}>
          <Card className="flex items-start gap-3 p-4">
            <Camera className="size-5 shrink-0 text-muted" aria-hidden />
            <div className="text-sm">
              <p>{t('flights.scanner.text')}</p>
              <Badge tone="neutral" className="mt-2">
                {t('common.labels.comingSoon')}
              </Badge>
            </div>
          </Card>
        </Section>
      </div>
    </AppShell>
  );
}
