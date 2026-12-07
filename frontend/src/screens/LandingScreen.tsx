'use client';

import { Accessibility, ArrowRight, Building2, CheckCircle2, Globe2, Languages, Layers, Lock, Mail, Map, Plane, Route, Search, Shield, WifiOff } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import { CoverageBadge, FictionalBadge } from '@/components/layout/Badges';
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher';
import { Logo } from '@/components/layout/Logo';
import { Badge, Button, Card, Disclosure, SearchInput } from '@/components/ui';
import { useAirports } from '@/lib/data/context';
import { searchAirports } from '@/lib/data/search';
import type { MappingStatus } from '@/lib/map-package/types';
import { AppLink, useAppRouter } from '@/lib/navigation/router';
import { routes } from '@/lib/navigation/routes';

const STATUSES: MappingStatus[] = ['fully_mapped_verified', 'partially_mapped', 'mapping_in_progress', 'basic_information', 'navigation_unavailable'];

export function LandingScreen() {
  const t = useTranslations();
  const router = useAppRouter();
  const { data: airports } = useAirports();
  const [query, setQuery] = useState('');
  const results = useMemo(() => (airports && query.trim() ? searchAirports(airports, query, 6) : []), [airports, query]);
  const mapped = useMemo(() => (airports ?? []).filter((a) => a.navigationAvailable), [airports]);
  const others = useMemo(() => (airports ?? []).filter((a) => !a.navigationAvailable).slice(0, 8), [airports]);

  const features = [
    { key: 'routing', icon: Route },
    { key: 'floors', icon: Layers },
    { key: 'accessible', icon: Accessibility },
    { key: 'offline', icon: WifiOff },
    { key: 'flights', icon: Plane },
    { key: 'privacy', icon: Lock },
  ] as const;

  return (
    <div className="min-h-dvh bg-bg text-fg">
      <header className="safe-top sticky top-0 z-30 border-b border-line glass">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4">
          <AppLink href={routes.landing()} aria-label={t('common.appName')}>
            <Logo />
          </AppLink>
          <nav className="hidden items-center gap-5 text-sm font-medium text-muted md:flex" aria-label={t('a11y.mainNavigation')}>
            <a href="#how" className="hover:text-fg">
              {t('landing.howItWorks.title')}
            </a>
            <a href="#coverage" className="hover:text-fg">
              {t('landing.coverage.title')}
            </a>
            <a href="#features" className="hover:text-fg">
              {t('landing.features.title')}
            </a>
            <a href="#faq" className="hover:text-fg">
              {t('landing.faq.title')}
            </a>
          </nav>
          <div className="flex items-center gap-2">
            <LanguageSwitcher variant="chips" />
            <Button size="sm" onClick={() => router.push(routes.home())} icon={<ArrowRight className="size-4" aria-hidden />}>
              {t('nav.openApp')}
            </Button>
          </div>
        </div>
      </header>

      <main id="main">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_left,_rgba(37,99,235,0.18),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(56,189,248,0.18),_transparent_50%)]" />
          <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-14 md:grid-cols-2 md:py-20">
            <div className="flex flex-col justify-center gap-5">
              <Badge tone="brand" className="w-fit">
                {t('landing.hero.eyebrow')}
              </Badge>
              <h1 className="text-4xl font-bold leading-tight tracking-tight md:text-5xl">{t('landing.hero.headline')}</h1>
              <p className="max-w-xl text-lg text-muted">{t('landing.hero.description')}</p>
              <div className="relative max-w-xl">
                <SearchInput value={query} onChange={setQuery} placeholder={t('landing.hero.searchPlaceholder')} aria-label={t('landing.hero.searchPlaceholder')} />
                {results.length > 0 && (
                  <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-2xl border border-line bg-card shadow-float">
                    {results.map((a) => (
                      <li key={a.id}>
                        <AppLink href={routes.airport(a.iata)} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-card-2">
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{a.name}</span>
                            <span className="block truncate text-xs text-muted">
                              {a.city}, {a.country} · {a.iata}
                            </span>
                          </span>
                          <CoverageBadge status={a.mappingStatus} short />
                        </AppLink>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="flex flex-wrap gap-3">
                <Button size="lg" onClick={() => router.push(routes.home())} icon={<Search className="size-5" aria-hidden />}>
                  {t('landing.hero.cta')}
                </Button>
                <Button size="lg" variant="outline" onClick={() => router.push(routes.map('DMO'))} icon={<Map className="size-5" aria-hidden />}>
                  {t('landing.hero.secondaryCta')}
                </Button>
              </div>
              <p className="text-sm text-muted">{t('landing.hero.noAccountNeeded')}</p>
            </div>
            <div className="flex items-center justify-center">
              <PhonePreview onOpen={() => router.push(routes.map('DMO', { from: 'node:n_A_L0_entrance_150_0', to: 'gate:gate_A12' }))} caption={t('landing.hero.previewCaption')} />
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="mx-auto w-full max-w-6xl px-4 py-14">
          <h2 className="text-3xl font-bold tracking-tight">{t('landing.howItWorks.title')}</h2>
          <ol className="mt-8 grid gap-4 md:grid-cols-3">
            {([1, 2, 3] as const).map((n) => (
              <li key={n}>
                <Card className="h-full p-5">
                  <span className="flex size-9 items-center justify-center rounded-full bg-brand text-sm font-bold text-brand-fg">{n}</span>
                  <h3 className="mt-3 text-lg font-semibold">{t(`landing.howItWorks.steps.${n}.title`)}</h3>
                  <p className="mt-1 text-sm text-muted">{t(`landing.howItWorks.steps.${n}.text`)}</p>
                </Card>
              </li>
            ))}
          </ol>
        </section>

        {/* Demo */}
        <section className="bg-card">
          <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-14 md:grid-cols-[1.2fr_1fr] md:items-center">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-3xl font-bold tracking-tight">{t('landing.demo.title')}</h2>
                <FictionalBadge />
              </div>
              <p className="mt-3 text-muted">{t('landing.demo.text')}</p>
              <Button className="mt-5" onClick={() => router.push(routes.map('DMO'))} icon={<ArrowRight className="size-4" aria-hidden />}>
                {t('landing.demo.cta')}
              </Button>
            </div>
            <Card className="p-5">
              <p className="text-sm font-semibold">{t('airports.detail.fictionalNotice')}</p>
            </Card>
          </div>
        </section>

        {/* Coverage */}
        <section id="coverage" className="mx-auto w-full max-w-6xl px-4 py-14">
          <h2 className="text-3xl font-bold tracking-tight">{t('landing.coverage.title')}</h2>
          <p className="mt-3 max-w-2xl text-muted">{t('landing.coverage.text')}</p>
          <div className="mt-6 grid gap-6 md:grid-cols-[1fr_1.4fr]">
            <Card className="p-5">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted">{t('landing.coverage.legendTitle')}</h3>
              <ul className="mt-3 flex flex-col gap-3">
                {STATUSES.map((s) => (
                  <li key={s} className="flex flex-col gap-1">
                    <CoverageBadge status={s} />
                    <span className="text-sm text-muted">{t(`coverage.${s}.description`)}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <div className="flex flex-col gap-3">
              {mapped.map((a) => (
                <AirportRow key={a.id} a={a} />
              ))}
              {others.map((a) => (
                <AirportRow key={a.id} a={a} />
              ))}
              <AppLink href={routes.airports()} className="inline-flex items-center gap-1 text-sm font-semibold text-brand-ink">
                {t('common.actions.viewAll')} <ArrowRight className="size-4" aria-hidden />
              </AppLink>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="bg-card">
          <div className="mx-auto w-full max-w-6xl px-4 py-14">
            <h2 className="text-3xl font-bold tracking-tight">{t('landing.features.title')}</h2>
            <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((f) => (
                <li key={f.key} className="rounded-2xl border border-line bg-bg p-5">
                  <f.icon className="size-6 text-brand-ink" aria-hidden />
                  <h3 className="mt-3 font-semibold">{t(`landing.features.items.${f.key}.title`)}</h3>
                  <p className="mt-1 text-sm text-muted">{t(`landing.features.items.${f.key}.text`)}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Multilingual + travellers + accessibility */}
        <section className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-14 md:grid-cols-3">
          <Card className="p-5">
            <Languages className="size-6 text-brand-ink" aria-hidden />
            <h2 className="mt-3 text-xl font-semibold">{t('landing.multilingual.title')}</h2>
            <p className="mt-1 text-sm text-muted">{t('landing.multilingual.text')}</p>
            <div className="mt-3 flex gap-2">
              {(['sq', 'en', 'de'] as const).map((l) => (
                <Badge key={l} tone="neutral">
                  <span lang={l}>{t(`common.languages.${l}`)}</span>
                </Badge>
              ))}
            </div>
          </Card>
          <Card className="p-5">
            <Globe2 className="size-6 text-brand-ink" aria-hidden />
            <h2 className="mt-3 text-xl font-semibold">{t('landing.travelers.title')}</h2>
            <ul className="mt-2 flex flex-col gap-2 text-sm text-muted">
              {([1, 2, 3, 4] as const).map((n) => (
                <li key={n} className="flex gap-2">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                  {t(`landing.travelers.items.${n}`)}
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-5">
            <Accessibility className="size-6 text-brand-ink" aria-hidden />
            <h2 className="mt-3 text-xl font-semibold">{t('landing.accessibility.title')}</h2>
            <ul className="mt-2 flex flex-col gap-2 text-sm text-muted">
              {([1, 2, 3, 4] as const).map((n) => (
                <li key={n} className="flex gap-2">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                  {t(`landing.accessibility.items.${n}`)}
                </li>
              ))}
            </ul>
          </Card>
        </section>

        {/* Airports & partners */}
        <section className="bg-navy text-white">
          <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-14 md:grid-cols-2">
            <div>
              <Building2 className="size-6 text-sky" aria-hidden />
              <h2 className="mt-3 text-2xl font-bold">{t('landing.airports.title')}</h2>
              <p className="mt-2 text-white/80">{t('landing.airports.text')}</p>
              <ul className="mt-4 grid gap-2 text-sm text-white/90 sm:grid-cols-2">
                {([1, 2, 3, 4] as const).map((n) => (
                  <li key={n} className="flex gap-2">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-sky" aria-hidden />
                    {t(`landing.airports.items.${n}`)}
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-3xl bg-white/5 p-6">
              <Shield className="size-6 text-sky" aria-hidden />
              <h2 className="mt-3 text-2xl font-bold">{t('landing.partners.title')}</h2>
              <p className="mt-2 text-white/80">{t('landing.partners.text')}</p>
              <a href="#contact" className="mt-4 inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-navy">
                <Mail className="size-4" aria-hidden /> {t('landing.partners.cta')}
              </a>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="mx-auto w-full max-w-3xl px-4 py-14">
          <h2 className="text-3xl font-bold tracking-tight">{t('landing.faq.title')}</h2>
          <div className="mt-6">
            {([1, 2, 3, 4, 5] as const).map((n) => (
              <Disclosure key={n} summary={t(`landing.faq.items.${n}.q`)} defaultOpen={n === 1}>
                {t(`landing.faq.items.${n}.a`)}
              </Disclosure>
            ))}
          </div>
        </section>

        {/* Contact */}
        <section id="contact" className="mx-auto w-full max-w-3xl px-4 pb-14">
          <Card className="p-6">
            <h2 className="text-2xl font-bold">{t('landing.contact.title')}</h2>
            <p className="mt-2 text-muted">{t('landing.contact.text')}</p>
            <p className="mt-3 flex items-center gap-2 text-sm">
              <Mail className="size-4 text-muted" aria-hidden />
              <span className="font-medium">{t('landing.contact.emailLabel')}:</span>
              <span className="text-muted">{t('landing.contact.emailPlaceholder')}</span>
            </p>
          </Card>
        </section>
      </main>

      <footer className="border-t border-line bg-card">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Logo />
            <nav className="flex flex-wrap gap-4" aria-label={t('a11y.mainNavigation')}>
              <AppLink href={routes.help()} className="hover:text-fg">
                {t('nav.help')}
              </AppLink>
              <AppLink href={routes.privacy()} className="hover:text-fg">
                {t('nav.privacy')}
              </AppLink>
              <AppLink href={routes.terms()} className="hover:text-fg">
                {t('nav.terms')}
              </AppLink>
              <AppLink href={routes.admin.root()} className="hover:text-fg">
                {t('nav.admin')}
              </AppLink>
            </nav>
          </div>
          <p>{t('landing.footer.tagline')}</p>
          <p>{t('landing.footer.osmAttribution')}</p>
          <p>{t('landing.footer.noFakeData')}</p>
          <p>{t('common.madeWithOpenData')}</p>
          <p>{t('landing.footer.rights', { year: new Date().getFullYear() })}</p>
        </div>
      </footer>
    </div>
  );
}

function AirportRow({ a }: { a: { id: string; iata: string; name: string; city: string; country: string; mappingStatus: MappingStatus; fictional: boolean } }) {
  const t = useTranslations();
  return (
    <AppLink href={routes.airport(a.iata)} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3 hover:bg-card-2">
      <span className="min-w-0">
        <span className="flex items-center gap-2">
          <span className="truncate font-medium">{a.name}</span>
          {a.fictional && <Badge tone="violet">{t('common.labels.fictional')}</Badge>}
        </span>
        <span className="block truncate text-xs text-muted">
          {a.city}, {a.country} · {a.iata}
        </span>
      </span>
      <CoverageBadge status={a.mappingStatus} />
    </AppLink>
  );
}

/** Stylised device frame with a static illustration of the route panel (no live GPS, no fake data). */
function PhonePreview({ onOpen, caption }: { onOpen: () => void; caption: string }) {
  const t = useTranslations();
  return (
    <figure className="flex flex-col items-center gap-3">
      <button type="button" onClick={onOpen} className="group relative w-[280px] rounded-[2.6rem] border-[10px] border-navy bg-navy shadow-float transition hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-focus" aria-label={t('landing.demo.cta')}>
        <div className="relative aspect-[9/19] overflow-hidden rounded-[2rem] bg-[#eef2f7]">
          <svg viewBox="0 0 270 560" className="absolute inset-0 h-full w-full" aria-hidden>
            <rect x="0" y="0" width="270" height="560" fill="#eef2f7" />
            <rect x="12" y="90" width="246" height="330" rx="10" fill="#f8fafc" stroke="#cbd5e1" />
            <rect x="24" y="110" width="222" height="120" rx="6" fill="#dbeafe" />
            <rect x="24" y="250" width="222" height="150" rx="6" fill="#dcfce7" />
            <rect x="24" y="236" width="222" height="12" rx="3" fill="#fde68a" />
            {[0, 1, 2, 3, 4].map((i) => (
              <rect key={i} x={30 + i * 44} y="258" width="34" height="26" rx="4" fill="#f1f5f9" stroke="#cbd5e1" />
            ))}
            {[0, 1, 2].map((i) => (
              <rect key={i} x={40 + i * 70} y="120" width="50" height="40" rx="4" fill="#f1f5f9" stroke="#cbd5e1" />
            ))}
            <path d="M135 400 V 300 H 200 V 262" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M135 400 V 300 H 200 V 262" fill="none" stroke="#2563eb" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="135" cy="400" r="9" fill="#2563eb" stroke="#fff" strokeWidth="3" />
            <circle cx="200" cy="262" r="8" fill="#ef4444" stroke="#fff" strokeWidth="3" />
            <rect x="12" y="430" width="246" height="118" rx="18" fill="#fff" />
            <rect x="30" y="448" width="140" height="10" rx="5" fill="#0b1628" />
            <rect x="30" y="466" width="90" height="8" rx="4" fill="#94a3b8" />
            <rect x="30" y="490" width="210" height="36" rx="10" fill="#2563eb" />
            <rect x="20" y="24" width="230" height="40" rx="12" fill="#fff" />
            <rect x="34" y="38" width="120" height="10" rx="5" fill="#0b1628" />
            <rect x="196" y="34" width="44" height="18" rx="9" fill="#ede9fe" />
          </svg>
          <div className="absolute inset-x-0 bottom-6 flex flex-col items-center gap-1 px-6 text-center">
            <span className="rounded-full bg-navy/80 px-3 py-1 text-[11px] font-semibold text-white group-hover:bg-brand">{t('landing.demo.cta')}</span>
          </div>
        </div>
      </button>
      <figcaption className="text-center text-xs text-muted">{caption}</figcaption>
    </figure>
  );
}
