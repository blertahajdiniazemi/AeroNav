'use client';

import { UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { Badge, Button, Card, CardHeader, Input, Select } from '@/components/ui';
import { useAdmin, useAdminQuery } from '@/lib/admin/context';
import type { Role } from '@/lib/admin/types';
import { AdminShell } from './AdminShell';
import { DataTable, ErrorNotice, Loading, PageHeader, useAction, useFormatDate } from './shared';

const ROLES: Role[] = ['super_admin', 'gis_admin', 'data_reviewer', 'airport_partner', 'commercial_partner', 'passenger'];

export function UsersScreen() {
  const t = useTranslations();
  const fmt = useFormatDate();
  const { provider, user } = useAdmin();
  const { run, busy } = useAction();
  const users = useAdminQuery('users', (p) => p.listUsers());
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('data_reviewer');
  const [temporary, setTemporary] = useState<{ email: string; password: string } | null>(null);

  const invite = async () => {
    const u = await run(() => provider.inviteUser(email.trim(), role), t('admin.users.invited'));
    if (u) {
      setEmail('');
      setTemporary(u.temporaryPassword ? { email: u.email, password: u.temporaryPassword } : null);
      users.refresh();
    }
  };
  const changeRole = async (id: string, next: Role) => {
    const u = await run(() => provider.setRole(id, next), t('admin.users.roleUpdated'));
    if (u) users.refresh();
  };

  return (
    <AdminShell title={t('admin.users.title')}>
      <PageHeader title={t('admin.users.title')} subtitle={t('admin.users.intro')} />
      <ErrorNotice error={users.error} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          {users.loading && !users.data ? (
            <Loading />
          ) : (
            <DataTable
              rows={users.data ?? []}
              rowKey={(u) => u.id}
              empty={t('admin.common.results', { count: 0 })}
              columns={[
                {
                  key: 'email',
                  label: t('admin.users.email'),
                  render: (u) => (
                    <span className="flex items-center gap-2">
                      {u.email}
                      {u.id === user?.id && <Badge tone="brand">{t('admin.users.you')}</Badge>}
                    </span>
                  ),
                },
                {
                  key: 'role',
                  label: t('admin.users.role'),
                  render: (u) =>
                    u.id === user?.id ? (
                      <span title={t('admin.users.cannotChangeOwnRole')}>{t(`admin.roles.${u.role}`)}</span>
                    ) : (
                      <Select aria-label={t('admin.users.role')} value={u.role} onChange={(e) => changeRole(u.id, e.target.value as Role)} options={ROLES.map((r) => ({ value: r, label: t(`admin.roles.${r}`) }))} disabled={busy} />
                    ),
                },
                { key: 'created', label: t('admin.users.created'), render: (u) => <span className="whitespace-nowrap">{fmt(u.createdAt, false)}</span> },
              ]}
            />
          )}
        </div>
        <Card className="p-4">
          <CardHeader title={t('admin.users.invite')} />
          <form
            className="mt-3 flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void invite();
            }}
          >
            <Input label={t('admin.users.email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <Select label={t('admin.users.role')} value={role} onChange={(e) => setRole(e.target.value as Role)} options={ROLES.map((r) => ({ value: r, label: t(`admin.roles.${r}`) }))} />
            <Button type="submit" loading={busy} icon={<UserPlus className="size-4" aria-hidden />}>
              {t('admin.users.invite')}
            </Button>
            <p className="text-xs text-muted">{provider.mode === 'demo' ? t('admin.users.inviteHint') : t('admin.users.temporaryPasswordHint')}</p>
          </form>
          {temporary && (
            <div role="status" className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <p>{t('admin.users.temporaryPassword', { email: temporary.email })}</p>
              <code className="mt-1 block select-all break-all font-mono text-base font-semibold">{temporary.password}</code>
              <p className="mt-1 text-xs text-muted">{t('admin.users.temporaryPasswordHint')}</p>
              <Button type="button" size="sm" variant="ghost" className="mt-2" onClick={() => setTemporary(null)}>
                {t('common.actions.close')}
              </Button>
            </div>
          )}
        </Card>
      </div>
    </AdminShell>
  );
}
