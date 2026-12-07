'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Locale } from '@/lib/map-package/types';

const LANG: Record<Locale, string> = { en: 'en-GB', sq: 'sq-AL', de: 'de-DE' };

/** Optional spoken instructions via the browser's speech synthesis (never required, honest about availability). */
export function useVoice(locale: Locale, enabled: boolean) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setAvailable(false);
      return;
    }
    const check = () => {
      const voices = window.speechSynthesis.getVoices();
      setAvailable(voices.length === 0 ? null : voices.some((v) => v.lang.toLowerCase().startsWith(locale)));
    };
    check();
    window.speechSynthesis.addEventListener('voiceschanged', check);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', check);
  }, [locale]);
  const speak = useCallback(
    (text: string) => {
      if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window) || !available) return;
      if (last.current === text) return;
      last.current = text;
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = LANG[locale];
      const voice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith(locale));
      if (voice) u.voice = voice;
      window.speechSynthesis.speak(u);
    },
    [enabled, available, locale],
  );
  const stop = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    last.current = null;
  }, []);
  return { available, speak, stop };
}
