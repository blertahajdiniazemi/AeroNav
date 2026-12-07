'use client';

import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { Badge, Button, Card, CardHeader, Input, Select, Sheet } from '@/components/ui';
import { useAdmin, useAdminQuery } from '@/lib/admin/context';
import type { Partner } from '@/lib/admin/types';
import { AdminShell } from './AdminShell';
import { AirportSelect, DataTable, ErrorNotice, Loading, PageHeader, STATUS_TONE, useAction, useAdminAirports } from './shared';

type NewPartner = Omit<Partner, 'id'>;
const STATUSES: Partner['status'][] = ['prospect', 'active', 'inactive'];

export function PartnersScreen() {
  const t = useTranslations();
  const { provider } = useAdmin();
  const { run, busy } = useAction();
  const partners = useAdminQuery('partners', (p) => p.listPartners());
  const airports = useAdminAirports();
  const [adding, setAdding] = useState<NewPartner | null>(null);
  const airportMissing = !!adding && adding.type === 'airport' && !adding.airportId;
  const airportLabel = (id: string | null | undefined) => {
    const a = id ? airports.data?.find((x) => x.id === id) : undefined;
    return a ? `${a.iata} · ${a.name}` : (id ?? '—');
  };

  const save = async () => {
    if (!adding || airportMissing) return;
    const saved = await run(() => provider.addPartner(adding), t('admin.partners.saved'));
    if (saved) {
      setAdding(null);
      partners.refresh();
    }
  };
  const table = (type: Partner['type']) => (
    <DataTable
      rows={(partners.data ?? []).filter((p) => p.type === type)}
      rowKey={(p) => p.id}
      empty={t('admin.partners.empty')}
      columns={[
        { key: 'name', label: t('admin.partners.fields.name'), render: (p) => <span className="font-medium">{p.name}</span> },
        ...(type === 'airport' ? [{ key: 'airport', label: t('admin.common.airport'), render: (p: Partner) => <span className="whitespace-nowrap">{airportLabel(p.airportId)}</span> }] : []),
        { key: 'contact', label: t('admin.partners.fields.contact'), render: (p) => p.contact ?? '—' },
        { key: 'status', label: t('common.labels.status'), render: (p) => <Badge tone={STATUS_TONE[p.status]}>{t(`admin.partners.status.${p.status}`)}</Badge> },
        { key: 'sponsored', label: t('admin.partners.sponsoredListings'), render: (p) => <span className="tabular-nums">{p.sponsoredListings}</span> },
      ]}
    />
  );

  return (
    <AdminShell title={t('admin.partners.title')}>
      <PageHeader
        title={t('admin.partners.title')}
        subtitle={t('admin.partners.sponsoredRule')}
        actions={
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setAdding({ type: 'airport', name: '', contact: null, status: 'prospect', sponsoredListings: 0, airportId: null })}>
            {t('admin.partners.add')}
          </Button>
        }
      />
      <ErrorNotice error={partners.error} />
      {partners.loading && !partners.data ? (
        <Loading />
      ) : (
        <div className="flex flex-col gap-6">
          <section>
            <h3 className="mb-2 text-sm font-semibold">{t('admin.partners.airportPartners')}</h3>
            {table('airport')}
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold">{t('admin.partners.commercialPartners')}</h3>
            {table('commercial')}
          </section>
          <Card className="p-4">
            <CardHeader title={t('admin.partners.sponsoredListings')} />
            <p className="mt-2 text-sm text-muted">{t('admin.partners.sponsoredExplainer')}</p>
          </Card>
        </div>
      )}
      <Sheet open={!!adding} onClose={() => setAdding(null)} title={t('admin.partners.add')} side="right">
        {adding && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <Select label={t('admin.partners.fields.type')} value={adding.type} onChange={(e) => setAdding({ ...adding, type: e.target.value as Partner['type'] })} options={[{ value: 'airport', label: t('admin.partners.airportPartners') }, { value: 'commercial', label: t('admin.partners.commercialPartners') }]} />
            {adding.type === 'airport' && (
              <div className="flex flex-col gap-1">
                <AirportSelect value={adding.airportId ?? ''} onChange={(id) => setAdding({ ...adding, airportId: id || null })} airports={airports.data} allowEmpty />
                {airportMissing && <p className="text-xs text-muted">{t('admin.partners.airportRequired')}</p>}
              </div>
            )}
            <Input label={t('admin.partners.fields.name')} value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} required />
            <Input label={t('admin.partners.fields.contact')} value={adding.contact ?? ''} onChange={(e) => setAdding({ ...adding, contact: e.target.value || null })} />
            <Select label={t('common.labels.status')} value={adding.status} onChange={(e) => setAdding({ ...adding, status: e.target.value as Partner['status'] })} options={STATUSES.map((s) => ({ value: s, label: t(`admin.partners.status.${s}`) }))} />
            <Input label={t('admin.partners.sponsoredListings')} type="number" min={0} value={adding.sponsoredListings} onChange={(e) => setAdding({ ...adding, sponsoredListings: Math.max(0, Number.parseInt(e.target.value || '0', 10)) })} />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setAdding(null)}>
                {t('common.actions.cancel')}
              </Button>
              <Button type="submit" loading={busy} disabled={airportMissing}>
                {t('common.actions.save')}
              </Button>
            </div>
          </form>
        )}
      </Sheet>
    </AdminShell>
  );
}
