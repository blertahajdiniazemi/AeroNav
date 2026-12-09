import { createTranslator } from 'use-intl';
import { messages } from '@/i18n/messages';
import type { LocalizedText } from '@/lib/map-package/types';

const LOCALES = ['en', 'sq', 'de'] as const;
type Translate = (key: string, values?: Record<string, string | number>) => string;
const translators = new Map<string, Translate>();

function translator(locale: (typeof LOCALES)[number]): Translate {
  let t = translators.get(locale);
  if (!t) {
    t = createTranslator({ locale, messages: messages[locale] }) as unknown as Translate;
    translators.set(locale, t);
  }
  return t;
}

/**
 * A message rendered in every supported language, for names that are stored in map data although nobody
 * typed them (a floor created by an import, a zone without a name). Mirrors `localized()` in the backend.
 */
export function localizedMessage(key: string, values?: Record<string, string | number>): LocalizedText {
  const out: Record<string, string> = {};
  for (const locale of LOCALES) out[locale] = translator(locale)(key, values);
  return out as unknown as LocalizedText;
}
