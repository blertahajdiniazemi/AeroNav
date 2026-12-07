import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/app/globals.css';
import de from '../../locales/de.json';
import en from '../../locales/en.json';
import sq from '../../locales/sq.json';
import { AppProviders, EmbedIntl } from '@/app-shell/AppRoot';
import { ScreenRouter } from '@/app-shell/ScreenRouter';
import { EMBED_MAP_ASSETS, INLINE_GLYPHS_URL, type MapAssets } from '@/components/map/assets';
import { staticProvider } from '@/lib/data/static-provider';
import type { Locale } from '@/lib/map-package/types';
import { EMBED_GLYPHS } from './glyphs';
import { Html, useMemoryRouter } from './router';

const MESSAGES: Record<Locale, Record<string, unknown>> = { en, sq, de };
// Static hosts for the preview may not serve `.pbf`, so glyphs travel inside the bundle.
const MAP_ASSETS: MapAssets = { ...EMBED_MAP_ASSETS, glyphsUrl: INLINE_GLYPHS_URL, inlineGlyphs: EMBED_GLYPHS };

function App() {
  const { router, location } = useMemoryRouter();
  return (
    <EmbedIntl locale={location.locale} messages={MESSAGES[location.locale]}>
      <Html locale={location.locale}>
        <AppProviders router={router} dataProvider={staticProvider} mapAssets={MAP_ASSETS}>
          <ScreenRouter pathname={location.pathname} />
        </AppProviders>
      </Html>
    </EmbedIntl>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
