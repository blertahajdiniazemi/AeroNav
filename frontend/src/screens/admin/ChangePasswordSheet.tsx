'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'use-intl';
import { Button, Input, Sheet, useToast } from '@/components/ui';
import { useAdmin } from '@/lib/admin/context';
import { AdminError } from '@/lib/admin/types';
import { errorMessage } from './shared';

/** Same minimum as the backend (`PasswordChangeRequest.new_password`). */
export const MIN_PASSWORD_LENGTH = 10;

/** Lets the signed-in administrator replace their password (invited staff start with a one-time temporary one). */
export function ChangePasswordSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations();
  const toast = useToast();
  const { provider } = useAdmin();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tooShort = next.length > 0 && next.length < MIN_PASSWORD_LENGTH;
  const mismatch = confirm.length > 0 && next !== confirm;
  const incomplete = !current || next.length < MIN_PASSWORD_LENGTH || next !== confirm;

  const close = () => {
    setCurrent('');
    setNext('');
    setConfirm('');
    setError(null);
    onClose();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (incomplete) return;
    setBusy(true);
    setError(null);
    try {
      await provider.changePassword(current, next);
      toast(t('admin.account.passwordChanged'), 'success');
      close();
    } catch (err) {
      setError(err instanceof AdminError && err.code === 'invalidPassword' ? t('admin.account.currentPasswordIncorrect') : errorMessage(t, err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={close} title={t('admin.account.changePassword')} side="right">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input label={t('admin.account.currentPassword')} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required error={error ?? undefined} />
        <Input
          label={t('admin.account.newPassword')}
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          required
          hint={tooShort ? undefined : t('admin.account.passwordRules')}
          error={tooShort ? t('admin.account.passwordRules') : undefined}
        />
        <Input
          label={t('admin.account.confirmPassword')}
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          required
          error={mismatch ? t('admin.account.passwordMismatch') : undefined}
        />
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={close}>
            {t('common.actions.cancel')}
          </Button>
          <Button type="submit" loading={busy} disabled={busy || incomplete}>
            {t('common.actions.save')}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
