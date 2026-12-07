import type { AppLocale } from './routing';
import en from '../../../locales/en.json';
import sq from '../../../locales/sq.json';
import de from '../../../locales/de.json';

export type Messages = typeof en;

export const messages: Record<AppLocale, Messages> = { en, sq: sq as Messages, de: de as Messages };

export function messagesFor(locale: AppLocale): Messages {
  return messages[locale] ?? messages.en;
}
